import type { PluginContext, PluginMqttClient } from '@attraccess/plugins-backend-sdk';
import type { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import cookieParser from 'cookie-parser';
import httpRequest from 'supertest';
import type { AuditEvent, AuditRecorder } from '../../../../api/src/audit/recorder/audit-event';
import type { spyOnWagoStorage } from '../../backend/storage-spy.test-utils';
import type { WagoTestStorage } from '../../backend/storage/testing';
import { ApiTokenService } from '../../../../api/src/users-and-auth/auth/api-token/api-token.service';
import { SessionService } from '../../../../api/src/users-and-auth/auth/session.service';
import { TwoFactorService } from '../../../../api/src/users-and-auth/auth/two-factor.service';
import { AuthAuditLogger } from '../../../../api/src/users-and-auth/rate-limiting/auth-audit.logger';
import { RbacService } from '../../../../api/src/users-and-auth/rbac/rbac.service';
import { SessionStrategy } from '../../../../api/src/users-and-auth/strategies/session.strategy';
import { heartbeatTopic, discoveryTopic } from '../../backend/protocol';
import type { WagoCommissioningSessionRow } from '../../backend/storage';
import { WagoDeviceLock } from '../../backend/controllers/device-lock';
import { WagoSetupController } from '../../backend/setup/controller';
import { WagoSetupService } from '../../backend/setup/service';
import { until } from '../../backend/setup/run.test-utils';
import type { managedFixture } from '../../backend/setup/setup.test-utils';
import type { WagoController } from '../../backend/controllers/entity';
import { WagoCredentialRotationService } from '../../backend/credentials/service';
import { WagoControllerApi } from '../../backend/controllers/controller';
import { WagoNetworkChangeService } from '../../backend/network/service';
import { WagoService } from '../../backend/controllers/service';
import type { WagoConfigurationSnapshot } from '../../backend/configuration/model';
import { SessionPermissionSync } from '../../../../api/src/users-and-auth/auth/sso/session-permission-sync';

export const pluginId = 'abcdefghijklmnopqrstu';
export const principal = { userId: 42, authenticationMethod: 'api-token' as const, apiTokenId: 19 };
/**
 * WAGO needs only `resources.update`: `fixture-token` is a resource-manager token, and
 * `settings-token` (system settings without resource permissions) is refused on every WAGO route.
 */
const apiTokenPermissions: Record<string, string[]> = {
  'fixture-token': ['resources.update'],
  'settings-token': ['system.settings.manage'],
};
export const verifier = 'v'.repeat(43);
export const privateValue = 'fixture-only-password-never-audit';
export const snapshot: WagoConfigurationSnapshot = {
  version: 1,
  physicalPoints: [{ id: 'point', hardwareProfile: '751-9301', channel: 0 }],
  logicalChannels: [
    {
      id: 'output',
      physicalPointId: 'point',
      profile: 'generic-digital-output',
      capabilities: ['output'],
      disconnectPolicy: { mode: 'immediate' },
    },
  ],
};
export class FixtureMqtt implements PluginMqttClient {
  readonly handlers = new Map<string, Set<Parameters<PluginMqttClient['subscribe']>[2]>>();
  readonly publish = jest.fn<ReturnType<PluginMqttClient['publish']>, Parameters<PluginMqttClient['publish']>>(
    async () => undefined,
  );
  async subscribe(_serverId: number, topic: string, handler: Parameters<PluginMqttClient['subscribe']>[2]) {
    const handlers = this.handlers.get(topic) ?? new Set();
    this.handlers.set(topic, handlers);
    handlers.add(handler);
    return {
      unsubscribe: () => {
        handlers.delete(handler);
      },
    };
  }
  async receive(topic: string, payload: object) {
    const parts = topic.split('/');
    for (const [filter, handlers] of this.handlers) {
      const expected = filter.split('/');
      if (expected.length !== parts.length || !expected.every((part, index) => part === '+' || part === parts[index]))
        continue;
      for (const handler of [...handlers])
        await handler({ serverId: 1, topic, payload: Buffer.from(JSON.stringify(payload)) });
    }
  }
  async announce(hardwareId: string, enrollmentSecret: string) {
    expect(this.handlers.get('attraccess/wago/discovery/+')?.size).toBe(1);
    const handlers = ['attraccess/wago/discovery/+', discoveryTopic(hardwareId)].flatMap((topic) => [
      ...(this.handlers.get(topic) ?? []),
    ]);
    for (const handler of handlers)
      await handler({
        serverId: 1,
        topic: discoveryTopic(hardwareId),
        payload: Buffer.from(
          JSON.stringify({
            hardwareId,
            pairingCode: verifier,
            enrollmentSecret,
            protocolVersion: '1.0.0',
            runtimeVersion: '0.1.0',
            capabilities: ['claim', 'claim-expiry-v1', 'heartbeat', 'configuration-v1'],
          }),
        ),
      });
  }
}

/** One audit record as the host stores it: the recorded event with the generated operation id and plugin id. */
export type AuditRow = {
  action: string;
  outcome: string;
  operationId: string;
  pluginId: string;
  actorId: number | null;
  authenticationMethod: string | null;
  apiTokenId: number | null;
  subjectId: number | null;
  subjectType: string;
  details: Record<string, unknown>;
};

/**
 * Stands in for the host's audit recorder: it keeps what the host's plugin projection admitted (an event outside the
 * plugin's declared domain policy has no domain and is dropped, as the recorder does). The durable audit provider
 * behind the recorder is the host's, covered by its own tests.
 */
export class AuditSink implements AuditRecorder {
  readonly rows: AuditRow[] = [];
  private nextOperation = 1;
  async record(event: AuditEvent) {
    if (!event.domain) return { status: 'unavailable' as const };
    this.rows.push({
      action: event.action,
      outcome: event.outcome ?? 'succeeded',
      operationId: event.operationId ?? `operation-${this.nextOperation++}`,
      pluginId,
      actorId: event.actor.id,
      authenticationMethod: event.actor.authenticationMethod,
      apiTokenId: event.actor.apiTokenId ?? null,
      subjectId: event.subject.id,
      subjectType: event.subject.type,
      details: { ...event.details },
    });
    return { status: 'recorded' as const };
  }
}

export class AuditFixtureState {
  directory!: string;
  /** The in-memory record port behind the plugin's storage. */
  storage!: WagoTestStorage;
  /** The same tables with every call spied, as the plugin reaches them through `context.storage`. */
  spy!: ReturnType<typeof spyOnWagoStorage>;
  sink!: AuditSink;
  wago!: WagoService;
  setups!: WagoSetupService;
  managed!: ReturnType<typeof managedFixture>;
  app!: INestApplication;
  mqtt!: FixtureMqtt;
  context!: PluginContext;
  session!: WagoCommissioningSessionRow;
  revoke = jest.fn(async () => undefined);
  async mountApi() {
    const module = await Test.createTestingModule({
      controllers: [WagoControllerApi, WagoSetupController],
      providers: [
        SessionStrategy,
        { provide: SessionPermissionSync, useValue: { syncIfDue: async () => 'skipped' } },
        { provide: WagoService, useValue: this.wago },
        { provide: WagoSetupService, useValue: this.setups },
        {
          provide: WagoDeviceLock,
          useFactory: () => new WagoDeviceLock(this.context, this.wago, this.managed as never),
        },
        { provide: WagoCredentialRotationService, useFactory: () => new WagoCredentialRotationService(this.context) },
        { provide: Symbol.for('attraccess.plugin.context'), useValue: this.context },
        // Only a controller claimed without a credential epoch rotates through a network change.
        { provide: WagoNetworkChangeService, useValue: { apply: jest.fn() } },
        { provide: SessionService, useValue: { validateSession: async () => null } },
        {
          provide: TwoFactorService,
          useValue: {
            getStatus: async () => ({ required: false }),
            getGateStatus: async () => ({ enabled: false, required: false, recoveryRequired: false }),
            // API tokens are refused while an administrator's two-factor recovery is pending (ATT-1471).
            isRecoveryPending: async () => false,
          },
        },
        {
          provide: RbacService,
          useValue: {
            getEffectivePermissions: async () =>
              new Set(['resources.update', 'system.settings.manage', 'users.api-tokens.manage']),
          },
        },
        {
          provide: ApiTokenService,
          useValue: {
            authenticate: async (token: string) =>
              token in apiTokenPermissions
                ? {
                    user: { id: principal.userId },
                    apiToken: { id: principal.apiTokenId, permissionKeys: apiTokenPermissions[token] },
                  }
                : null,
          },
        },
        { provide: AuthAuditLogger, useValue: { log: jest.fn() } },
      ],
    }).compile();
    this.app = module.createNestApplication();
    this.app.use(cookieParser());
    this.app.useLogger(false);
    await this.app.init();
    await this.app.listen(0, '127.0.0.1');
  }
  post(path: string, body: object = {}, token = 'fixture-token') {
    return httpRequest(this.app.getHttpServer())
      .post(`/wago/${path}`)
      .set('Authorization', `Bearer ${token}`)
      .send(body);
  }
  remove(id: number) {
    // Removal first cleans up the CC100 over managed SSH. That has its own specs; here the device step succeeds, so
    // these scenarios cover the audit and the server-side removal behind it.
    Object.assign(this.managed, {
      assertRemovable: async () => undefined,
      decommission: async () => undefined,
      retire: async () => undefined,
      forgetAccess: async () => undefined,
    });
    return httpRequest(this.app.getHttpServer())
      .delete(`/wago/controllers/${id}`)
      .set('Authorization', 'Bearer fixture-token');
  }
  async rows(action: string) {
    return this.sink.rows.filter((row) => row.action === `wago.${action}`);
  }
  async lifecycle(
    action: string,
    subjectId: number,
    outcome: 'succeeded' | 'failed' = 'succeeded',
    details: Record<string, string | number> = {},
  ) {
    const records = await this.rows(action);
    expect(records).toHaveLength(2);
    expect(records.map((row) => row.outcome)).toEqual(['attempted', outcome]);
    expect(records[0].operationId).toBe(records[1].operationId);
    for (const row of records)
      expect(row).toMatchObject({
        pluginId,
        actorId: 42,
        authenticationMethod: 'api-token',
        apiTokenId: 19,
        subjectId,
        subjectType: action.startsWith('commissioning.') ? 'wago.commissioning' : 'wago.controller',
      });
    expect(records[1].details).toEqual(details);
    return records;
  }
  async enrollAndClaim() {
    const credentials = await this.wago.createEnrollment(this.session.hardwareId, 1);
    await this.mqtt.announce(this.session.hardwareId, credentials.claimSecret);
    const { id } = await this.controllerByHardwareId(this.session.hardwareId);
    await this.wago.claim(id, 'Fixture', verifier, 1);
    const controller = await this.controllerById(id);
    expect(controller.trustState).toBe('claimed');
    return controller;
  }
  async saveAndPublish(id: number, value = snapshot, force = false) {
    await this.post(`controllers/${id}/configuration/draft`, { snapshot: value }).expect(201);
    const { body: review } = await this.post(`controllers/${id}/configuration/review`).expect(201);
    return (
      await this.post(`controllers/${id}/configuration/publish`, { force, reviewedHash: review.contentHash }).expect(
        201,
      )
    ).body;
  }
  async rotationReady(controller: WagoController) {
    const timestamp = new Date().toISOString();
    const heartbeat = {
      hardwareId: controller.hardwareId,
      protocolVersion: '1.0.0',
      runtimeVersion: '0.1.0',
      capabilities: ['claim', 'claim-expiry-v1', 'heartbeat', 'configuration-v1', 'credential-rotation-v1'],
      timestamp,
      streamId: '11111111-1111-4111-8111-111111111111',
      sequence: 1,
    };
    // A claim does not wait for its subscriptions, so the first heartbeats may find nobody listening.
    await until(async () => {
      await this.mqtt.receive(heartbeatTopic('attraccess/wago', controller.hardwareId), heartbeat);
      return (await this.controllerById(controller.id)).lastHeartbeatAt === timestamp;
    }, 'The accepted heartbeat');
    const updated = await this.controllerById(controller.id);
    expect(JSON.parse(updated.capabilities)).toContain('credential-rotation-v1');
  }
  observeRotationProvider() {
    const provider = this.context.getMqttCredentialProvisioning();
    const rotate = jest.fn(provider.rotate);
    jest.spyOn(this.context, 'getMqttCredentialProvisioning').mockReturnValue({ ...provider, rotate });
    return rotate;
  }
  async rotationRecord(controllerId: number) {
    const record = await this.storage.tables.credentialRotations.get(controllerId);
    if (!record) throw new Error(`controller ${controllerId} has no credential rotation record`);
    return record;
  }
  async controllerById(id: number) {
    const controller = await this.storage.tables.controllers.get(id);
    if (!controller) throw new Error(`controller ${id} is gone`);
    return controller;
  }
  async controllerByHardwareId(hardwareId: string) {
    const controller = await this.storage.tables.controllers.findOne({ where: { hardwareId } });
    if (!controller) throw new Error(`controller ${hardwareId} is gone`);
    return controller;
  }
  constructor() {
    this.mountApi = this.mountApi.bind(this);
    this.post = this.post.bind(this);
    this.remove = this.remove.bind(this);
    this.rows = this.rows.bind(this);
    this.lifecycle = this.lifecycle.bind(this);
    this.enrollAndClaim = this.enrollAndClaim.bind(this);
    this.saveAndPublish = this.saveAndPublish.bind(this);
    this.rotationReady = this.rotationReady.bind(this);
    this.observeRotationProvider = this.observeRotationProvider.bind(this);
    this.rotationRecord = this.rotationRecord.bind(this);
    this.controllerById = this.controllerById.bind(this);
    this.controllerByHardwareId = this.controllerByHardwareId.bind(this);
  }
}
