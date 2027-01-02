import { hostDataWithFlows } from '../../backend/persistence.test-utils';
import httpRequest from 'supertest';
import { PluginAuditHost } from '../../../../api/src/audit/plugin-audit-host';
import { sessionRow } from '../../backend/rows.test-utils';
import { spyOnWagoStorage } from '../../backend/storage-spy.test-utils';
import { createWagoTestStorage } from '../../backend/storage/testing';
import { WagoSetupService } from '../../backend/setup/service';
import { ADDRESS, managedFixture, resetController } from '../../backend/setup/setup.test-utils';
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
      hostData: hostDataWithFlows(async () => []),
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
    state.managed = managedFixture(state.storage.tables, state.context.secrets);
    const bootSetups = () => {
      state.setups = new WagoSetupService(state.context, state.wago, state.managed as never, artifacts);
      state.setups.onApplicationBootstrap();
    };
    bootSetups();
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
  it('rejects rotation without permission, confirmation, a fresh operational heartbeat or a pinned session before broker mutation', async () => {
    const controller = await state.enrollAndClaim();
    const rotate = state.observeRotationProvider();
    const path = `controllers/${controller.id}/credentials/rotate`;
    await state.post(path, { confirm: true }, 'settings-token').expect(403);
    await state.post(path, {}).expect(400);
    await state.post(path, { confirm: true, retry: 'yes' }).expect(400);
    // Successful discovery/claim alone cannot establish permanent runtime readiness.
    await state.post(path, { confirm: true }).expect(409);
    expect(JSON.parse((await state.controllerById(controller.id)).capabilities)).not.toContain(
      'credential-rotation-v1',
    );
    await state.rotationReady(controller);
    await state.storage.tables.controllers.update(
      { id: controller.id },
      { lastHeartbeatAt: new Date(Date.now() - 91_000).toISOString() },
    );
    await state.post(path, { confirm: true }).expect(409);
    await state.storage.tables.controllers.update({ id: controller.id }, { lastHeartbeatAt: new Date().toISOString() });
    await state.storage.tables.commissioningSessions.delete({ id: state.session.id });
    await state.post(path, { confirm: true }).expect(409);
    expect(rotate).not.toHaveBeenCalled();
    expect(await state.rows('credential_rotation')).toHaveLength(0);
    expect(await state.storage.tables.credentialRotations.count()).toBe(0);
  });

  it('completes rotation only on the correlated reconnect, redacts recovery status and preserves audit through original-broker removal', async () => {
    const controller = await state.enrollAndClaim();
    await state.rotationReady(controller);
    const rotate = state.observeRotationProvider();
    let dispatched!: (message: {
      topic: string;
      ack: { credentialEpoch: string; revision: number; token: string; status: string };
    }) => void;
    const dispatch = new Promise<Parameters<typeof dispatched>[0]>((resolve) => {
      dispatched = resolve;
    });
    state.mqtt.publish.mockImplementation(async (serverId, topic, payload, options) => {
      expect(serverId).toBe(1);
      expect(options).toEqual({ qos: 1, retain: false });
      expect(topic).toBe(`attraccess/wago/v1/controllers/${controller.hardwareId}/credentials/rotate`);
      const packet = JSON.parse(String(payload));
      const pending = await state.rotationRecord(controller.id);
      expect(pending.phase).toBe('pending');
      expect(pending.encryptedCredentials).not.toContain(privateValue);
      expect(JSON.parse(state.context.secrets.decrypt(pending.encryptedCredentials))).toEqual({
        username: `wago-controller-${controller.hardwareId}`,
        password: privateValue,
      });
      const ack = {
        credentialEpoch: packet.credentialEpoch,
        revision: packet.revision,
        token: packet.token,
        status: 'reconnected',
      };
      dispatched({ topic, ack });
    });
    let settled = false;
    const response = state
      .post(`controllers/${controller.id}/credentials/rotate`, { confirm: true })
      .expect(201)
      .then((value) => {
        settled = true;
        return value;
      });
    const { topic, ack } = await dispatch;
    for (const invalid of [
      { token: 'unrelated' },
      { credentialEpoch: 'old-enrollment' },
      { revision: ack.revision + 1 },
      { status: 'persisted' },
    ]) {
      await state.mqtt.receive(`${topic}/ack`, { ...ack, ...invalid });
      // Publication has resolved: invalid replies must not settle the waiting HTTP operation.
      await new Promise((resolve) => setTimeout(resolve, 25));
      expect(settled).toBe(false);
      expect((await state.rotationRecord(controller.id)).phase).toBe('pending');
      expect(await state.rows('credential_rotation')).toHaveLength(1);
    }
    await state.mqtt.receive(`${topic}/ack`, ack);
    const { body } = await response;
    expect(body).toEqual({ state: 'completed', revision: 1 });
    const completed = await state.rotationRecord(controller.id);
    expect(completed).toMatchObject({
      phase: 'completed',
      encryptedCredentials: null,
      credentialEpoch: controller.credentialEpoch,
    });
    const evidence = await state.lifecycle('credential_rotation', controller.id);
    expect(JSON.stringify(evidence)).not.toContain(privateValue);
    expect(JSON.stringify(evidence)).not.toContain(completed.token);
    const status = await httpRequest(state.app.getHttpServer())
      .get(`/wago/controllers/${controller.id}/credentials/rotation`)
      .set('Authorization', 'Bearer fixture-token')
      .expect(200);
    expect(status.body).toEqual(body);
    await state
      .post(`controllers/${controller.id}/credentials/rotate`, { confirm: true, retry: true })
      .expect(201, body);
    expect(rotate).toHaveBeenCalledTimes(1);
    expect(await state.rows('credential_rotation')).toHaveLength(2);
    // Discovery broker changes must not redirect revocation of the original credential identity.
    await state.storage.tables.controllers.update({ id: controller.id }, { mqttServerId: 2 });
    state.revoke.mockClear();
    await state.remove(controller.id).expect(200);
    expect(state.revoke).toHaveBeenCalledWith(
      expect.objectContaining({ mqttServerId: 1, identity: `wago-controller-${controller.hardwareId}` }),
    );
    expect(await state.storage.tables.credentialRotations.count()).toBe(0);
    expect(await state.rows('credential_rotation')).toEqual(evidence);
    await state.lifecycle('unclaim', controller.id);
  }, 30_000);

  it('reopens encrypted pending rotation and retries the same handoff', async () => {
    const controller = await state.enrollAndClaim();
    await state.rotationReady(controller);
    const rotate = state.observeRotationProvider();
    let firstPacket: Record<string, unknown>;
    state.mqtt.publish.mockImplementation(async (_serverId, _topic, payload) => {
      firstPacket = JSON.parse(String(payload));
      throw new Error(privateValue);
    });
    await state.post(`controllers/${controller.id}/credentials/rotate`, { confirm: true }).expect(409);
    const pending = await state.rotationRecord(controller.id);
    expect(pending).toMatchObject({ phase: 'pending', revision: 1 });
    expect(pending.encryptedCredentials).not.toContain(privateValue);
    const failedEvidence = await state.lifecycle('credential_rotation', controller.id, 'failed');
    await state.app.close();
    state.wago.onModuleDestroy();
    // A restart keeps the stored rows and the audit evidence; only the services are new.
    state.wago = new WagoService(state.context);
    await state.mountApi();
    expect(await state.rotationRecord(controller.id)).toEqual(pending);
    expect(await state.rows('credential_rotation')).toEqual(failedEvidence);
    // Broker credentials have already changed: recovery remains possible without fresh runtime liveness.
    await state.storage.tables.controllers.update(
      { id: controller.id },
      { lastHeartbeatAt: new Date(Date.now() - 91_000).toISOString() },
    );
    state.mqtt.publish.mockImplementation(async (_serverId, topic, payload) => {
      const packet = JSON.parse(String(payload));
      expect(packet).toMatchObject({
        token: firstPacket.token,
        revision: firstPacket.revision,
        credentialEpoch: firstPacket.credentialEpoch,
        password: privateValue,
      });
      await state.mqtt.receive(`${topic}/ack`, { ...packet, status: 'reconnected' });
    });
    await state.post(`controllers/${controller.id}/credentials/rotate`, { confirm: true, retry: true }).expect(201, {
      state: 'completed',
      revision: 1,
    });
    expect(rotate).toHaveBeenCalledTimes(1);
    expect((await state.rotationRecord(controller.id)).encryptedCredentials).toBeNull();
    const evidence = await state.rows('credential_rotation');
    expect(evidence.map((row) => row.outcome)).toEqual(['attempted', 'failed', 'attempted', 'succeeded']);
    expect(evidence[2].operationId).toBe(evidence[3].operationId);
    expect(evidence[2].operationId).not.toBe(evidence[0].operationId);
    expect(JSON.stringify(evidence)).not.toContain(privateValue);
    expect(JSON.stringify(evidence)).not.toContain(pending.token);
  });

  it('bounds a stalled rotation dispatch and retains encrypted recovery', async () => {
    const controller = await state.enrollAndClaim();
    await state.rotationReady(controller);
    const rotate = state.observeRotationProvider();
    const dispatched = new Promise<void>((resolve) => {
      state.mqtt.publish.mockImplementation(() => {
        resolve();
        return new Promise(() => undefined);
      });
    });
    const realDelay = setTimeout;
    // The HTTP request itself needs the event loop.
    jest.useFakeTimers({ doNotFake: ['nextTick', 'setImmediate', 'clearImmediate', 'queueMicrotask'] });
    try {
      const answered = jest.fn();
      const response = state
        .post(`controllers/${controller.id}/credentials/rotate`, { confirm: true })
        .then((result) => {
          answered();
          return result;
        });
      await dispatched;
      await jest.advanceTimersByTimeAsync(29_000);
      await new Promise((resolve) => realDelay(resolve, 100));
      expect(answered).not.toHaveBeenCalled();
      await jest.advanceTimersByTimeAsync(11_000);
      expect((await response).status).toBe(409);
    } finally {
      jest.useRealTimers();
    }
    expect(rotate).toHaveBeenCalledTimes(1);
    expect((await state.rotationRecord(controller.id)).phase).toBe('pending');
    expect((await state.rotationRecord(controller.id)).encryptedCredentials).not.toContain(privateValue);
    await state.lifecycle('credential_rotation', controller.id, 'failed');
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
      const credentials = await WagoService.prototype.createEnrollment.apply(state.wago, args);
      await state.mqtt.announce(args[0], credentials.claimSecret);
      return credentials;
    });
    // The fixture runtime answers the claim's subscriptions but not the pairing code the setup generated.
    jest.spyOn(state.wago, 'claim').mockImplementation(async (id) => {
      await state.storage.tables.controllers.update({ id }, { trustState: 'claimed' });
      return undefined as never;
    });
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

  it('persists publication, forced publication, rollback and idempotent rejection acknowledgement revisions', async () => {
    const controller = await state.enrollAndClaim();
    const first = await state.saveAndPublish(controller.id);
    await state.lifecycle('publication', controller.id, 'succeeded', { revision: first.revision });
    const forced = await state.saveAndPublish(controller.id, { ...snapshot, logicalChannels: [] }, true);
    await state.lifecycle('forced_publication', controller.id, 'succeeded', { revision: forced.revision });
    const { body: preview } = await httpRequest(state.app.getHttpServer())
      .get(`/wago/controllers/${controller.id}/configuration/revisions/${first.revision}/preview`)
      .set('Authorization', 'Bearer fixture-token')
      .expect(200);
    const { body: restored } = await state
      .post(`controllers/${controller.id}/configuration/rollback/${first.revision}`, {
        force: true,
        sourceHash: preview.revision.contentHash,
        currentHash: preview.current?.contentHash ?? null,
        draftHash: preview.draftHash,
      })
      .expect(201);
    await state.lifecycle('rollback', controller.id, 'succeeded', {
      sourceRevision: first.revision,
      revision: restored.revision,
    });
    // Feed the device report into the real report handler; reception itself is not an operator audit event.
    await state.wago['onConfigurationReported'](
      controller.id,
      Buffer.from(
        JSON.stringify({
          protocolVersion: 1,
          revision: restored.revision,
          contentHash: restored.contentHash,
          errors: [{ path: '$', code: 'fixture_rejected', message: privateValue }],
        }),
      ),
    );
    const rejected = await state.storage.tables.configurationRevisions.findOne({
      where: { controllerId: controller.id, revision: restored.revision },
    });
    if (!rejected) throw new Error('the restored revision is gone');
    expect(rejected.state).toBe('rejected');
    expect(await state.rows('rejection_acknowledgement')).toHaveLength(0);
    const expected = { contentHash: rejected.contentHash, reportedAt: rejected.reportedAt };
    await state
      .post(`controllers/${controller.id}/configuration/revisions/${rejected.revision}/acknowledge-rejection`, expected)
      .expect(201);
    await state
      .post(`controllers/${controller.id}/configuration/revisions/${rejected.revision}/acknowledge-rejection`, expected)
      .expect(201);
    await state.lifecycle('rejection_acknowledgement', controller.id, 'succeeded', { revision: rejected.revision });
    expect((await state.storage.tables.configurationRevisions.get(rejected.id))?.rejectionAcknowledgedBy).toBe(42);
    expect(await state.rows('publication')).toHaveLength(2); // Rollback must not nest publication lifecycles.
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
    await state.remove(controller.id).expect(500);
    await state.lifecycle('unclaim', controller.id);
    expect(await state.storage.tables.controllers.get(controller.id)).toBeNull();
  });

  it('records failed unclaim on credential revocation failure without deleting the controller', async () => {
    const controller = await state.enrollAndClaim();
    state.revoke.mockRejectedValueOnce(new Error(privateValue));
    await state.remove(controller.id).expect(500);
    await state.lifecycle('unclaim', controller.id, 'failed');
    expect(await state.storage.tables.controllers.get(controller.id)).not.toBeNull();
    expect(JSON.stringify(await state.rows('unclaim'))).not.toContain(privateValue);
  });

  it('retains failed publication evidence after allocation without recording transport errors', async () => {
    const controller = await state.enrollAndClaim();
    await state.post(`controllers/${controller.id}/configuration/draft`, { snapshot: snapshot }).expect(201);
    const { body: review } = await state.post(`controllers/${controller.id}/configuration/review`).expect(201);
    state.mqtt.publish.mockRejectedValueOnce(new Error(privateValue));
    await state
      .post(`controllers/${controller.id}/configuration/publish`, { reviewedHash: review.contentHash })
      .expect(500);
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

  it('retains source and allocated revision on rollback dispatch failure without duplicate publication events', async () => {
    const controller = await state.enrollAndClaim();
    const source = await state.saveAndPublish(controller.id);
    const { body: preview } = await httpRequest(state.app.getHttpServer())
      .get(`/wago/controllers/${controller.id}/configuration/revisions/${source.revision}/preview`)
      .set('Authorization', 'Bearer fixture-token')
      .expect(200);
    state.mqtt.publish.mockRejectedValueOnce(new Error(privateValue));
    await state
      .post(`controllers/${controller.id}/configuration/rollback/${source.revision}`, {
        force: true,
        sourceHash: source.contentHash,
        currentHash: preview.current?.contentHash ?? null,
        draftHash: preview.draftHash,
      })
      .expect(500);
    const pending = await state.storage.tables.configurationRevisions.findOne({
      where: { controllerId: controller.id, state: 'pending' },
    });
    if (!pending) throw new Error('no pending revision was retained');
    expect(pending.revision).toBe(source.revision + 1);
    await state.lifecycle('rollback', controller.id, 'failed', {
      sourceRevision: source.revision,
      revision: pending.revision,
    });
    expect(await state.rows('publication')).toHaveLength(2);
    expect(await state.rows('forced_publication')).toHaveLength(0);
    expect(JSON.stringify(await state.rows('rollback'))).not.toContain(privateValue);
  });

  it('retains the reused pending revision when a force without flow impacts repeatedly fails to dispatch', async () => {
    const controller = await state.enrollAndClaim();
    await state.post(`controllers/${controller.id}/configuration/draft`, { snapshot: snapshot }).expect(201);
    await state.post(`controllers/${controller.id}/configuration/review`).expect(201);
    state.mqtt.publish.mockRejectedValue(new Error(privateValue));
    await state.post(`controllers/${controller.id}/configuration/publish`, { force: true }).expect(500);
    await state.post(`controllers/${controller.id}/configuration/review`).expect(201);
    await state.post(`controllers/${controller.id}/configuration/publish`, { force: true }).expect(500);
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
      await state.wago['onConfigurationReported'](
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
