import { controlNode, hostDataWithFlows } from '../../backend/persistence.test-utils';
import httpRequest from 'supertest';
import { PluginAuditHost } from '../../../../api/src/audit/plugin-audit-host';
import { sessionRow } from '../../backend/rows.test-utils';
import { spyOnWagoStorage } from '../../backend/storage-spy.test-utils';
import { createWagoTestStorage } from '../../backend/storage/testing';
import { WagoSetupService } from '../../backend/setup/service';
import { WagoAccessService } from '../../backend/access/access';
import { WagoRemovalService } from '../../backend/controllers/removal.service';
import { ADDRESS, resetController } from '../../backend/setup/setup.test-utils';
import { WagoService } from '../../backend/controllers/service';
import { AuditFixtureState, AuditSink, privateValue, snapshot, pluginId, FixtureMqtt } from './fixture.test-utils';
import type { PluginAuditDomainDeclaration, PluginContext } from '@attraccess/plugins-backend-sdk';
import { mkdtemp, rm, mkdir, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import {
  registerPluginAuditDomains,
  resetPluginAuditRegistry,
} from '../../../../api/src/plugin-system/audit/audit-registry';
import plugin from '../../backend/plugin';
import { ConfigService } from '@nestjs/config';
import { EventEmitter2 } from '@nestjs/event-emitter';
import { EncryptionService } from '../../../../api/src/encryption/encryption.service';
import { createPluginAuditContext } from '../../../../api/src/plugin-system/runtime/audit-context';
import { WAGO_HARDWARE_PROFILE } from '../../backend/host/hardware-deployment';
import { type RuntimeArtifactManifest } from '../../backend/runtime/artifacts/catalog';
import { WagoRuntimeArtifactsService } from '../../backend/runtime/artifacts/service';

jest.mock('../../backend/ssh/session', () => jest.requireActual('../../backend/setup/setup.test-utils').sessionMock());
jest.mock('../../backend/ssh/host-identity', () =>
  jest.requireActual('../../backend/setup/setup.test-utils').hostIdentityMock(),
);
jest.mock('../../backend/setup/recognise', () =>
  jest.requireActual('../../backend/setup/setup.test-utils').recogniseMock(),
);

describe('composed WAGO hooks through the host audit bridge and the plugin record port', () => {
  let createEnrollment: WagoService['createEnrollment'];
  const state = new AuditFixtureState();
  beforeAll(() => {
    // Mirrors PluginModule loading: the host bridge admits only what the plugin registered.
    registerPluginAuditDomains(
      { name: '@attraccess/plugin-wago', id: pluginId },
      plugin.auditDomains as PluginAuditDomainDeclaration[],
    );
  });

  afterAll(() => {
    resetPluginAuditRegistry();
  });

  beforeEach(async () => {
    state.flowNodes = [];
    state.directory = await mkdtemp(join(tmpdir(), 'wago-audit-hooks-'));
    state.storage = createWagoTestStorage();
    state.spy = spyOnWagoStorage(state.storage);
    state.sink = new AuditSink();
    state.mqtt = new FixtureMqtt();
    state.revoke.mockReset().mockResolvedValue(undefined);
    const provision: ReturnType<PluginContext['getMqttCredentialProvisioning']>['provision'] = async (input) => ({
      ...input,
      providerId: 'fixture',
      password: privateValue,
    });
    const encryption = new EncryptionService(
      new ConfigService({ app: { MAIN_SECRET: 'isolated-audit-fixture-encryption-key' } }),
    );
    state.context = {
      manifest: { id: pluginId, name: 'wago-fixture', version: '1.0.0', pluginDirectory: state.directory },
      ...state.spy.context,
      hostData: hostDataWithFlows(async () => state.flowNodes),
      // The SDK host provider, mapping onto the audit recorder port.
      audit: createPluginAuditContext(pluginId, () => new PluginAuditHost(state.sink)),
      mqtt: state.mqtt,
      events: new EventEmitter2(),
      logger: { log: jest.fn(), error: jest.fn(), warn: jest.fn() },
      get: () => {
        throw new Error('Unexpected fixture provider resolution');
      },
      onEvent: () => ({ off: () => undefined }),
      emitEvent: () => undefined,
      flows: { trigger: async () => undefined },
      devices: {
        register: () => ({ setReady: () => undefined, changed: () => undefined, unregister: () => undefined }),
      },
      notifications: {
        dispatch: async () => undefined,
      },
      startBlocked: { invalidate: () => undefined },
      resourceAccess: new Proxy({} as PluginContext['resourceAccess'], {
        get: () => () => {
          throw new Error('Unexpected fixture resource access query');
        },
      }),
      secrets: {
        encrypt: (value) => encryption.encryptForPlugin(pluginId, value),
        decrypt: (value) => encryption.decryptForPlugin(pluginId, value),
      },
      getMqttServerConfig: async () => ({
        id: 1,
        name: 'fixture',
        host: 'broker.example.test',
        port: 8883,
        useTls: true,
        username: 'fixture',
        password: privateValue,
        clientId: null,
      }),
      getMqttCredentialProvisioning: () => ({
        availableProviders: async () => [{ providerId: 'fixture', displayName: 'fixture' }],
        provision,
        rotate: provision,
        revoke: state.revoke,
      }),
    };
    state.wago = new WagoService(state.context);
    createEnrollment = state.wago.createEnrollment;
    jest.spyOn(state.wago, 'createEnrollment');
    await state.wago.onApplicationBootstrap();
    resetController();
    const artifacts = new WagoRuntimeArtifactsService();
    const artifactDirectory = join(state.directory, 'artifact');
    await mkdir(artifactDirectory);
    const image = `ghcr.io/attraccess/wago-cc100-runtime@sha256:${'a'.repeat(64)}`;
    const artifactManifest: RuntimeArtifactManifest = {
      schemaVersion: 1,
      runtime: 'attraccess-wago-cc100',
      runtimeVersion: '0.1.0',
      protocolVersion: '1.0.0',
      image,
      hardware: {
        models: ['751-9301'],
        platform: 'linux/arm/v7',
        firmwareBaseline: '31',
        profile: WAGO_HARDWARE_PROFILE,
      },
    };
    jest.spyOn(artifacts, 'acquire').mockResolvedValue({
      digest: 'a'.repeat(64),
      bytes: 512,
      image,
      path: join(artifactDirectory, 'runtime.tar'),
      directory: artifactDirectory,
      cleanup: async () => undefined,
      manifest: artifactManifest,
    });
    jest.spyOn(artifacts, 'current').mockResolvedValue({
      digest: 'a'.repeat(64),
      bytes: 512,
      image,
      manifest: artifactManifest,
    });
    await writeFile(join(artifactDirectory, 'runtime.tar'), 'fixture');
    state.access = new WagoAccessService(state.context);
    const bootSetups = () => {
      state.setups = new WagoSetupService(state.context, state.wago, state.access, artifacts);
      state.setups.onApplicationBootstrap();
    };
    bootSetups();
    state.removal = new WagoRemovalService(state.context, state.wago, state.access);
    await state.mountApi();
    state.session = await state.storage.tables.commissioningSessions.insert(
      sessionRow({
        hardwareId: 'audit-fixture',
        mqttServerId: 1,
        targetHost: '10.99.0.1',
        hostKeyFingerprint: `SHA256:${'A'.repeat(43)}`,
        controllerName: 'Fixture',
        state: 'completed',
      }),
    );
  });

  afterEach(async () => {
    state.setups?.onModuleDestroy();
    await state.app?.close();
    state.wago?.onModuleDestroy();
    await rm(state.directory, { recursive: true, force: true });
    jest.restoreAllMocks();
  });
  it('rejects unauthenticated lifecycle requests before creating audit evidence', async () => {
    await httpRequest(state.app.getHttpServer())
      .post('/wago/setup')
      .send({ address: ADDRESS, name: 'Pool house', password: privateValue })
      .expect(401);
    expect(await state.sink.rows.length).toBe(0);
    expect(jest.mocked(state.wago.createEnrollment)).not.toHaveBeenCalled();
  });

  it('audits a setup with the token that started it, and no password or MQTT credential', async () => {
    jest.mocked(state.wago.createEnrollment).mockImplementation(async (...args) => {
      const credentials = await createEnrollment(...args);
      await state.mqtt.announce(args[0], credentials.claimSecret);
      return credentials;
    });
    // The fixture runtime answers the claim's subscriptions but not the pairing code the setup generated.
    jest.spyOn(state.wago, 'claim').mockImplementation(async (id) => {
      await state.storage.tables.controllers.update({ id }, { trustState: 'claimed' });
      return undefined as never;
    });
    jest.spyOn(state.wago.values, 'reportedSince').mockReturnValue(true);
    const settings = await state.wago.getSettings();
    jest.spyOn(state.wago, 'getSettings').mockResolvedValue({ ...settings, defaultMqttServerId: 1 });
    const { body } = await state.post('setup', { address: ADDRESS, name: 'Pool house' }).expect(201);
    expect(body.failure).toBeUndefined();
    const outcomes = async () => (await state.rows('commissioning.setup')).map((row) => row.outcome);
    for (let tries = 0; (await outcomes()).length < 2 && tries < 1_500; tries++)
      await new Promise((resolve) => setTimeout(resolve, 20));
    expect((await state.storage.tables.commissioningSessions.get(body.setup.id))?.failure).toBeNull();
    expect(await outcomes()).toEqual(['attempted', 'succeeded']);
    for (const row of await state.rows('commissioning.setup'))
      expect(row).toMatchObject({ pluginId, actorId: 42, apiTokenId: 19, subjectId: body.setup.id });
    expect(JSON.stringify(state.sink.rows)).not.toContain(privateValue);
  }, 60_000);

  it('persists publication and forced publication, and records nothing for a restore', async () => {
    const controller = await state.enrollAndClaim();
    const first = await state.saveAndPublish(controller.id);
    await state.lifecycle('publication', controller.id, 'succeeded', { revision: first.revision });
    state.flowNodes.push(
      controlNode('command', { controllerId: controller.id, parts: [snapshot.logicalChannels[0].id] }, { flowId: 3 }),
    );
    const forced = await state.saveAndPublish(controller.id, { ...snapshot, logicalChannels: [] }, true);
    await state.lifecycle('forced_publication', controller.id, 'succeeded', { revision: forced.revision });
    const recorded = state.sink.rows.length;
    await state.post(`controllers/${controller.id}/configuration/revisions/${first.revision}/restore`).expect(201);
    expect(state.sink.rows).toHaveLength(recorded);
    expect(JSON.stringify(state.sink.rows)).not.toContain(privateValue);
  });

  it('records exactly one unclaim and retains success after session cleanup fails', async () => {
    const controller = await state.enrollAndClaim();
    const original = state.sink.record.bind(state.sink);
    jest.spyOn(state.sink, 'record').mockImplementation(async (event) => {
      if (event.action === 'wago.unclaim') {
        const persisted = await state.storage.tables.controllers.get(controller.id);
        expect(Boolean(persisted)).toBe(event.outcome === 'attempted');
      }
      return original(event);
    });
    // Actual removal succeeds; deleting the commissioning record afterwards fails.
    state.spy.spied.commissioningSessions.delete.mockRejectedValue(new Error('fixture cleanup failed'));
    await state.remove(controller.id).expect(200);
    await state.lifecycle('unclaim', controller.id);
    expect(await state.storage.tables.controllers.get(controller.id)).toBeNull();
  });

  it('removes the controller although its MQTT login cannot be revoked, and names the login', async () => {
    const controller = await state.enrollAndClaim();
    state.revoke.mockRejectedValue(new Error(privateValue));
    const { body } = await state.remove(controller.id).expect(200);
    expect(body).toEqual({
      leftoverLogins: [{ server: 'fixture', username: `wago-controller-${controller.hardwareId}` }],
    });
    await state.lifecycle('unclaim', controller.id);
    expect(await state.storage.tables.controllers.get(controller.id)).toBeNull();
    expect(JSON.stringify(await state.rows('unclaim'))).not.toContain(privateValue);
  });

  it('retains failed publication evidence after allocation without recording transport errors', async () => {
    const controller = await state.enrollAndClaim();
    await state.post(`controllers/${controller.id}/configuration/draft`, { snapshot: snapshot }).expect(201);
    state.mqtt.publish.mockRejectedValueOnce(new Error(privateValue));
    await state.post(`controllers/${controller.id}/configuration/apply`).expect(500);
    const [revision] = await state.storage.tables.configurationRevisions.find({
      where: { controllerId: controller.id },
    });
    expect(revision).toMatchObject({ revision: 1, state: 'pending' });
    const records = await state.rows('publication');
    expect(records.map((row) => row.outcome)).toEqual(['attempted', 'failed']);
    expect(records[0].operationId).toBe(records[1].operationId);
    expect(JSON.stringify(records)).not.toContain(privateValue);
    expect(records[1].details).toEqual({ revision: revision.revision });
  });

  it('retains the reused pending revision when a force without flow impacts repeatedly fails to dispatch', async () => {
    const controller = await state.enrollAndClaim();
    await state.post(`controllers/${controller.id}/configuration/draft`, { snapshot: snapshot }).expect(201);
    state.mqtt.publish.mockRejectedValue(new Error(privateValue));
    await state.post(`controllers/${controller.id}/configuration/apply`, { force: true }).expect(500);
    await state.post(`controllers/${controller.id}/configuration/apply`, { force: true }).expect(500);
    const revisions = await state.storage.tables.configurationRevisions.find({
      where: { controllerId: controller.id },
    });
    expect(revisions).toHaveLength(1);
    // Nothing was overridden, so these are ordinary publications.
    expect(await state.rows('forced_publication')).toHaveLength(0);
    const records = await state.rows('publication');
    expect(records.map((row) => row.outcome)).toEqual(['attempted', 'failed', 'attempted', 'failed']);
    expect(records[1].details).toEqual({ revision: revisions[0].revision });
    expect(records[3].details).toEqual({ revision: revisions[0].revision });
    expect(records[0].operationId).toBe(records[1].operationId);
    expect(records[2].operationId).toBe(records[3].operationId);
    expect(records[0].operationId).not.toBe(records[2].operationId);
  });

  it.each(['accepted', 'rejected', 'transport_failure', 'timeout', 'stalled_dispatch', 'shutdown'] as const)(
    'persists an authenticated manual command with its real dispatched UUID and %s result',
    async (status) => {
      const controller = await state.enrollAndClaim();
      const revision = await state.saveAndPublish(controller.id);
      await state.wago['publications'].onConfigurationReported(
        controller.id,
        Buffer.from(JSON.stringify({ revision: revision.revision, contentHash: revision.contentHash })),
      );
      let commandId: string;
      state.mqtt.publish.mockImplementation(async (_server, topic, payload) => {
        if (!topic.endsWith('/commands')) return;
        const command = JSON.parse(payload.toString());
        commandId = command.id;
        expect((await state.rows('manual_command')).map((row) => row.outcome)).toEqual(['attempted']);
        expect((await state.rows('manual_command'))[0].details).toEqual({
          commandId,
          channelId: 'output',
          operation: 'set',
        });
        if (status === 'transport_failure') throw new Error(privateValue);
        if (status === 'timeout') return;
        if (status === 'stalled_dispatch') return new Promise<void>(() => undefined);
        if (status === 'shutdown') {
          state.wago.onModuleDestroy();
          return;
        }
        const acknowledgement = { id: commandId, status, message: privateValue };
        await state.mqtt.receive(`attraccess/wago/v1/controllers/other-controller/acknowledgements`, acknowledgement);
        expect(await state.rows('manual_command')).toHaveLength(1);
        await state.mqtt.receive(
          `attraccess/wago/v1/controllers/${controller.hardwareId}/acknowledgements`,
          acknowledgement,
        );
      });
      const { body: result } = await state
        .post(`controllers/${controller.id}/commands`, {
          channelId: 'output',
          action: 'set',
          value: true,
          expectedConfigurationRevision: revision.revision,
          acknowledgementTimeoutSeconds: 1,
        })
        .expect(201);
      const expectedResult =
        status === 'accepted'
          ? 'acknowledged'
          : status === 'stalled_dispatch'
            ? 'timeout'
            : status === 'shutdown'
              ? 'transport_failure'
              : status;
      expect(result).toEqual({ commandId, channelId: 'output', operation: 'set', result: expectedResult });
      expect(commandId).toMatch(/^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i);
      await state.lifecycle('manual_command', controller.id, status === 'accepted' ? 'succeeded' : 'failed', result);
      await state.mqtt.receive(`attraccess/wago/v1/controllers/${controller.hardwareId}/acknowledgements`, {
        id: commandId,
        status: 'accepted',
      });
      expect(await state.rows('manual_command')).toHaveLength(2);
      expect(JSON.stringify(await state.rows('manual_command'))).not.toContain(privateValue);
      expect((await state.rows('manual_command'))[1].details).not.toHaveProperty('value');
    },
  );
});
