import { createWagoTestStorage, type WagoTestStorage } from '../storage/testing';
import type { PluginContext, PluginMqttMessage } from '@attraccess/plugins-backend-sdk';
import { createCipheriv, createDecipheriv, randomBytes } from 'node:crypto';
import { MemoryDeviceAdapter } from '../../cc100-runtime/src/io/adapters';
import type { RuntimeState } from '../../cc100-runtime/src/runtime';
import { WagoRuntime } from '../../cc100-runtime/src/runtime';
import { WagoCredentialRotationService, WagoCredentialRotationUncertainError } from './service';
import { FAST_HEARTBEAT_CAPABILITY } from '../../shared/capabilities';

describe('credential rotation with in-memory storage and fixture broker transport', () => {
  let storage: WagoTestStorage;
  let service: WagoCredentialRotationService;
  let context: PluginContext;
  let receive: (message: PluginMqttMessage) => void | Promise<void>;
  let owned: boolean;
  let abort: AbortController;
  const principal = { userId: 12, authenticationMethod: 'session' as const };
  const identity = 'wago-controller-fixture';
  const credentialEpoch = '11111111-1111-4111-8111-111111111111';
  const credential = {
    providerId: 'fixture',
    identity,
    username: identity,
    password: 'synthetic-rotation-secret',
    vhost: '/',
  };
  const rotate = jest.fn();
  const publish = jest.fn();
  const record = jest.fn();
  const unsubscribe = jest.fn();
  const guard = () => ({
    assertOwned: async () => {
      if (!owned) throw new Error('lease_lost');
    },
    signal: abort.signal,
    deadline: Date.now() + 60_000,
  });

  beforeEach(async () => {
    jest.clearAllMocks();
    owned = true;
    abort = new AbortController();
    storage = createWagoTestStorage();
    await storage.tables.controllers.insert({
      id: 1,
      hardwareId: 'fixture',
      trustState: 'claimed',
      mqttServerId: 2,
      name: 'Fixture',
      pairingCodeHash: '',
      credentialEpoch,
      protocolVersion: '1.0.0',
      runtimeVersion: '0.1.0',
      capabilities: '["credential-rotation-v1"]',
      lastHeartbeatAt: new Date().toISOString(),
      lastSeenAt: new Date().toISOString(),
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    });
    const key = randomBytes(32);
    context = {
      storage: storage.storage,
      persistence: storage.persistence,
      getMqttCredentialProvisioning: () => ({ rotate }),
      mqtt: {
        publish,
        subscribe: async (_server, _topic, handler) => {
          receive = handler;
          return { unsubscribe };
        },
      },
      audit: { record },
      logger: { warn: jest.fn() },
      secrets: {
        encrypt: (plaintext) => {
          const iv = randomBytes(12);
          const cipher = createCipheriv('aes-256-gcm', key, iv);
          const encrypted = Buffer.concat([cipher.update(plaintext, 'utf8'), cipher.final()]);
          return Buffer.concat([iv, cipher.getAuthTag(), encrypted]).toString('base64');
        },
        decrypt: (encrypted) => {
          const bytes = Buffer.from(encrypted, 'base64');
          const decipher = createDecipheriv('aes-256-gcm', key, bytes.subarray(0, 12));
          decipher.setAuthTag(bytes.subarray(12, 28));
          return Buffer.concat([decipher.update(bytes.subarray(28)), decipher.final()]).toString('utf8');
        },
      },
    } as unknown as PluginContext;
    rotate.mockResolvedValue(credential);
    record.mockResolvedValue({ status: 'recorded' });
    publish.mockImplementation(async (serverId, topic, payload) => {
      const { revision, token } = JSON.parse(payload);
      await receive({
        serverId,
        topic: `${topic}/ack`,
        payload: Buffer.from(JSON.stringify({ revision, token, credentialEpoch, status: 'reconnected' })),
      });
    });
    service = new WagoCredentialRotationService(context);
  });
  afterEach(async () => {
    jest.useRealTimers();
  });

  const row = () => storage.tables.credentialRotations.get(1);
  const updateController = (patch: Parameters<WagoTestStorage['tables']['controllers']['update']>[1]) =>
    storage.tables.controllers.update({ id: 1 }, patch);
  it.each([0, 2100])(
    'persists encrypted handoff and requires reconnect acknowledgement with %i ms clock skew',
    async (skew) => {
      await updateController({ lastHeartbeatAt: new Date(Date.now() + skew).toISOString() });
      let acknowledge!: () => Promise<void>;
      let started!: () => void;
      const dispatched = new Promise<void>((resolve) => {
        started = resolve;
      });
      publish.mockImplementation(async (serverId, topic, payload, options) => {
        expect(options).toEqual({ qos: 1, retain: false });
        const persisted = await row();
        expect(persisted?.phase).toBe('pending');
        expect(persisted?.encryptedCredentials).not.toContain(credential.password);
        const { revision, token } = JSON.parse(payload);
        acknowledge = async () => {
          await receive({
            serverId,
            topic: `${topic}/ack`,
            payload: Buffer.from(
              JSON.stringify({ revision, token, credentialEpoch: credentialEpoch, status: 'reconnected' }),
            ),
          });
        };
        await receive({
          serverId,
          topic: `${topic}/ack`,
          payload: Buffer.from(
            JSON.stringify({ revision, token: 'wrong', credentialEpoch: credentialEpoch, status: 'reconnected' }),
          ),
        });
        started();
      });
      const operation = service.rotate(1, 'attraccess/wago', principal, guard());
      await dispatched;
      expect((await row())?.phase).toBe('pending');
      expect(record.mock.calls.map(([event]) => event.outcome)).not.toContain('succeeded');
      await acknowledge();
      await expect(operation).resolves.toEqual({ state: 'completed', revision: 1 });
      expect(await row()).toMatchObject({ phase: 'completed', encryptedCredentials: null });
      expect(unsubscribe).toHaveBeenCalledTimes(1);
      expect(JSON.stringify(record.mock.calls)).not.toContain(credential.password);
      expect(rotate).toHaveBeenCalledWith(
        expect.objectContaining({
          topicPolicy: expect.objectContaining({
            subscribe: expect.arrayContaining(['attraccess/wago/v1/controllers/fixture/credentials/rotate']),
          }),
        }),
      );
    },
  );

  it('ignores oversized and over-nested acknowledgements even when their token is valid', async () => {
    let acknowledge!: () => Promise<void>;
    let started!: () => void;
    const dispatched = new Promise<void>((resolve) => {
      started = resolve;
    });
    publish.mockImplementation(async (serverId, topic, payload) => {
      const { revision, token } = JSON.parse(payload);
      const valid = { revision, token, credentialEpoch, status: 'reconnected' };
      acknowledge = async () => {
        await receive({ serverId, topic: `${topic}/ack`, payload: Buffer.from(JSON.stringify(valid)) });
      };
      await receive({
        serverId,
        topic: `${topic}/ack`,
        payload: Buffer.from(JSON.stringify({ ...valid, padding: 'x'.repeat(64 * 1024) })),
      });
      await receive({
        serverId,
        topic: `${topic}/ack`,
        payload: Buffer.from(JSON.stringify({ ...valid, nested: JSON.parse('{"a":'.repeat(8) + '1' + '}'.repeat(8)) })),
      });
      started();
    });
    const operation = service.rotate(1, 'attraccess/wago', principal, guard());
    await dispatched;
    expect((await row())?.phase).toBe('pending');
    await acknowledge();
    await expect(operation).resolves.toEqual({ state: 'completed', revision: 1 });
  });

  it('times out, then retries the same durable credential and token after service restart without rotating again', async () => {
    jest.useFakeTimers({ doNotFake: ['nextTick', 'setImmediate'] });
    let started!: () => void;
    const dispatched = new Promise<void>((resolve) => {
      started = resolve;
    });
    publish.mockImplementation(async () => {
      started();
    });
    const operation = service.rotate(1, 'attraccess/wago', principal, guard());
    const failure = expect(operation).rejects.toBeInstanceOf(WagoCredentialRotationUncertainError);
    await dispatched;
    const firstPayload = publish.mock.calls[0][2];
    await jest.advanceTimersByTimeAsync(30_000);
    await failure;
    expect((await row())?.phase).toBe('pending');
    jest.useRealTimers();
    // Recovery resends the already rotated credential even when liveness has been lost.
    await updateController({ lastHeartbeatAt: null });
    publish.mockImplementation(async (serverId, topic, payload) => {
      const retried = JSON.parse(payload);
      const first = JSON.parse(firstPayload);
      expect({ ...retried, expiresAt: first.expiresAt }).toEqual(first);
      expect(Date.parse(retried.expiresAt)).toBeGreaterThan(Date.now());
      const { revision, token } = JSON.parse(payload);
      await receive({
        serverId,
        topic: `${topic}/ack`,
        payload: Buffer.from(
          JSON.stringify({ revision, token, credentialEpoch: credentialEpoch, status: 'reconnected' }),
        ),
      });
    });
    await expect(
      new WagoCredentialRotationService(context).rotate(1, 'attraccess/wago', principal, guard(), true),
    ).resolves.toEqual({ state: 'completed', revision: 1 });
    expect(rotate).toHaveBeenCalledTimes(1);
  });

  it('preserves uncertain provisioning and refuses to repeat provider mutation after ownership loss', async () => {
    rotate.mockImplementation(async () => {
      owned = false;
      return credential;
    });
    await expect(service.rotate(1, 'attraccess/wago', principal, guard())).rejects.toThrow('incomplete');
    expect(await row()).toMatchObject({ phase: 'provisioning', encryptedCredentials: null });
    expect(publish).not.toHaveBeenCalled();
    owned = true;
    await expect(service.rotate(1, 'attraccess/wago', principal, guard(), true)).rejects.toThrow('uncertain');
    expect(rotate).toHaveBeenCalledTimes(1);
  });

  it('does not finish after lease loss during the handoff', async () => {
    publish.mockImplementation(async () => {
      owned = false;
      abort.abort();
    });
    await expect(service.rotate(1, 'attraccess/wago', principal, guard())).rejects.toThrow('incomplete');
    expect((await row())?.phase).toBe('pending');
    expect(unsubscribe).toHaveBeenCalledTimes(1);
  });

  it('refuses old runtime capabilities before touching broker credentials or audit', async () => {
    await updateController({ capabilities: '["commands"]' });
    await expect(service.rotate(1, 'attraccess/wago', principal, guard())).rejects.toThrow('credential-rotation-v1');
    expect(rotate).not.toHaveBeenCalled();
    expect(record).not.toHaveBeenCalled();
    expect(await row()).toBeNull();
  });

  it('requires the persisted registration epoch before any broker mutation', async () => {
    await updateController({ credentialEpoch: null });
    await expect(service.rotate(1, 'attraccess/wago', principal, guard())).rejects.toThrow('credential epoch');
    expect(rotate).not.toHaveBeenCalled();
  });

  it.each([
    null,
    'invalid',
    new Date(Date.now() - 90_001).toISOString(),
    new Date(Date.now() + 3_600_000).toISOString(),
  ])('refuses a claimed controller without fresh permanent heartbeat evidence (%p)', async (lastHeartbeatAt) => {
    await updateController({ lastHeartbeatAt });
    await expect(service.rotate(1, 'attraccess/wago', principal, guard())).rejects.toThrow(
      'permanent controller heartbeat',
    );
    expect(rotate).not.toHaveBeenCalled();
    expect(publish).not.toHaveBeenCalled();
    expect(record).not.toHaveBeenCalled();
    expect(await row()).toBeNull();
  });

  it('accepts the stored heartbeat checkpoint of a fast-heartbeat runtime that is older than 25 s', async () => {
    // The stored heartbeat is written about every 30 s, so the 25 s presence threshold must not apply to it.
    await updateController({
      capabilities: JSON.stringify(['credential-rotation-v1', FAST_HEARTBEAT_CAPABILITY]),
      lastHeartbeatAt: new Date(Date.now() - 40_000).toISOString(),
    });
    rotate.mockRejectedValueOnce(new Error('provider stopped here'));
    await expect(service.rotate(1, 'attraccess/wago', principal, guard())).rejects.not.toThrow(
      'permanent controller heartbeat',
    );
    expect(rotate).toHaveBeenCalled();
  });

  it('returns the typed uncertain error when MQTT dispatch stalls past its deadline', async () => {
    jest.useFakeTimers({ doNotFake: ['nextTick', 'setImmediate'] });
    let entered!: () => void;
    let finish!: () => void;
    const started = new Promise<void>((resolve) => {
      entered = resolve;
    });
    const pending = new Promise<void>((resolve) => {
      finish = resolve;
    });
    publish.mockImplementation(async () => {
      entered();
      await pending;
    });
    const operation = service.rotate(1, 'attraccess/wago', principal, guard());
    const rejected = expect(operation).rejects.toBeInstanceOf(WagoCredentialRotationUncertainError);
    await started;
    const payload = JSON.parse(publish.mock.calls[0][2]);
    // Installed runtimes reject an expiry more than 30 s ahead of their own clock, which may run 5 s behind.
    expect(Date.parse(payload.expiresAt) - (Date.now() - 5_000)).toBeLessThanOrEqual(30_000);
    expect(Date.parse(payload.expiresAt) - Date.now()).toBeGreaterThanOrEqual(20_000);
    await jest.advanceTimersByTimeAsync(30_000);
    await rejected;
    finish();
    expect((await row())?.phase).toBe('pending');
  });

  it('keeps the credential when the broker did not answer the handoff in time, and a retry sends the same', async () => {
    const answer = publish.getMockImplementation() as (...args: unknown[]) => Promise<void>;
    publish.mockRejectedValueOnce(Object.assign(new Error('no answer'), { name: 'MqttAcknowledgementTimeoutError' }));
    await expect(service.rotate(1, 'attraccess/wago', principal, guard())).rejects.toBeInstanceOf(
      WagoCredentialRotationUncertainError,
    );
    const pending = await row();
    expect(pending).toMatchObject({ phase: 'pending', encryptedCredentials: expect.any(String) });
    // The controller may have it by now: another rotation would lock it out.
    await expect(service.rotate(1, 'attraccess/wago', principal, guard())).rejects.toThrow('Retry the pending');

    publish.mockImplementation(answer);
    await expect(service.rotate(1, 'attraccess/wago', principal, guard(), true)).resolves.toEqual({
      state: 'completed',
      revision: 1,
    });
    const [first, second] = publish.mock.calls.map(([, , payload]) => JSON.parse(payload));
    expect({ ...second, expiresAt: first.expiresAt }).toEqual(first);
    expect(second.password).toBe(credential.password);
    expect(rotate).toHaveBeenCalledTimes(1);
  });

  it('does not call manual instructions a completed rotation', async () => {
    rotate.mockResolvedValue({ username: identity, instructions: ['synthetic-manual-instruction'] });
    await expect(service.rotate(1, 'attraccess/wago', principal, guard())).rejects.toThrow('incomplete');
    expect(await row()).toBeNull();
    expect(publish).not.toHaveBeenCalled();
    expect(JSON.stringify(record.mock.calls)).not.toContain('synthetic-manual-instruction');
  });

  it('guards original-broker removal and rejects downgrade of any rotation history', async () => {
    await service.rotate(1, 'attraccess/wago', principal, guard());
    await expect(service.assertRemovalBroker(1, 9)).rejects.toThrow('original rotation broker');
    await expect(service.assertRemovalBroker(1, 2)).resolves.toBeUndefined();
    expect((await row())?.revision).toBe(1);
  });

  it('keeps the completed rotation history until its controller registration is deleted', async () => {
    await service.rotate(1, 'attraccess/wago', principal, guard());
    expect(await service.status(1)).toEqual({ state: 'completed', revision: 1 });
    expect(await row()).toMatchObject({ phase: 'completed', encryptedCredentials: null });
    await storage.tables.controllers.delete({ id: 1 });
    expect(await row()).toBeNull();
    expect(await service.status(1)).toEqual({ state: 'none' });
  });

  it('composes the real backend and runtime across persistence, fixture authentication and reconnect acknowledgement', async () => {
    let persisted: RuntimeState = {
      credentials: {
        username: identity,
        password: 'old-fixture',
        prefix: 'attraccess/wago',
        credentialEpoch: credentialEpoch,
      },
      outputs: {},
      commandIds: [],
    };
    const listeners = new Map<string, (payload: Buffer) => void | Promise<void>>();
    let authenticatedPassword = 'old-fixture';
    const runtime = new WagoRuntime({
      hardwareId: 'fixture',
      prefix: 'attraccess/wago',
      pairingCode: 'fixture',
      store: {
        load: async () => structuredClone(persisted),
        save: async (state) => {
          persisted = structuredClone(state);
        },
      },
      device: new MemoryDeviceAdapter(),
      transport: {
        subscribe: async (topic, handler) => {
          listeners.set(topic, (payload) => handler(payload, { release: () => undefined }));
        },
        publish: async (topic, payload) => {
          if (topic.endsWith('/credentials/rotate/ack')) {
            expect(authenticatedPassword).toBe(credential.password);
            await receive({ serverId: 2, topic, payload: Buffer.from(JSON.stringify(payload)) });
          }
        },
      },
      reconnectCredentials: async (next) => {
        expect(persisted.credentials).toEqual(next);
        // Fixture authentication accepts only the password actually returned by the broker mutation.
        if (next.password !== credential.password) throw new Error('fixture_authentication_failed');
        authenticatedPassword = next.password;
        await runtime.acknowledgeCredentialRotation(next);
      },
    });
    await runtime.start();
    publish.mockImplementation(async (_serverId, topic, payload) => {
      await listeners.get(topic)?.(Buffer.from(payload));
    });
    await expect(service.rotate(1, 'attraccess/wago', principal, guard())).resolves.toEqual({
      state: 'completed',
      revision: 1,
    });
    expect(persisted.credentials?.password).toBe(credential.password);
    expect((await row())?.encryptedCredentials).toBeNull();
  });

  describe('a controller claimed without a credential epoch', () => {
    const withoutRotation = () => storage.tables.controllers.update({ id: 1 }, { capabilities: '["heartbeat"]' });
    const manage = (state: 'managed' | 'verified') =>
      storage.tables.managedAccess.insert({
        sessionId: 5,
        controllerId: 1,
        host: '10.0.0.7',
        fingerprint: 'SHA256:fixture',
        token: 'a'.repeat(32),
        state,
        encryptedCredentials: 'sealed',
        keyFingerprint: 'SHA256:key',
      });

    it('receives it over managed SSH by re-applying its current broker', async () => {
      await withoutRotation();
      await manage('managed');
      await expect(service.epochDelivery(1)).resolves.toEqual({ targetHost: '10.0.0.7', mqttServerId: 2 });
    });

    it.each(['without managed access', 'while managed access is incomplete'])(
      'is told to be commissioned again %s',
      async (variant) => {
        await withoutRotation();
        if (variant !== 'without managed access') await manage('verified');
        await expect(service.epochDelivery(1)).rejects.toThrow('commission it again');
      },
    );

    it('needs no delivery once the runtime offers rotation, even before a fresh heartbeat', async () => {
      await expect(service.epochDelivery(1)).resolves.toBeNull();
      await storage.tables.controllers.update(
        { id: 1 },
        { lastHeartbeatAt: new Date(Date.now() - 120_000).toISOString() },
      );
      await expect(service.epochDelivery(1)).resolves.toBeNull();
    });

    it('is told to bring the controller online, not to update its runtime, without a fresh heartbeat', async () => {
      await withoutRotation();
      await manage('managed');
      await storage.tables.controllers.update(
        { id: 1 },
        { lastHeartbeatAt: new Date(Date.now() - 120_000).toISOString() },
      );
      await expect(service.epochDelivery(1)).rejects.toThrow('must be online');
    });
  });
});
