import type { PluginContext, PluginMqttMessage } from '@attraccess/plugins-backend-sdk';
import { createWagoTestStorage, type WagoTestStorage } from '../storage/testing';
import { WagoNetworkChangeService, networkChangeInput } from './service';
import { WagoManagedRuntimeService } from '../runtime/managed/service';
import { managedSsh } from '../runtime/managed/transport/ssh';
import { createHash } from 'node:crypto';
import { lookup } from 'node:dns/promises';
import type { BuildRuntimeArtifact } from '../runtime/artifacts/build';
import { WagoDeviceOperations } from '../runtime/device-operations';
import { resetTestFixture } from './setup.test-fixture';
import { RuntimeUpdateError } from '../runtime/update/coordinator';
import { WagoService } from '../controllers/service';

jest.mock('../controllers/service', () => ({ WagoService: class {} }));
jest.mock('../runtime/artifacts/service', () => ({ WagoRuntimeArtifactsService: class {} }));
jest.mock('../runtime/readiness/readiness', () => ({ WagoCommissioningReadiness: class {} }));
jest.mock('../runtime/managed/transport/ssh', () => ({ managedSsh: jest.fn() }));
jest.mock('../runtime/managed/root-login', () => ({ rootLoginAccepted: async () => true, runAsRoot: jest.fn() }));
jest.mock('node:dns/promises', () => ({ lookup: jest.fn() }));

const artifact = {
  imageId: `sha256:${'1'.repeat(64)}`,
  image: `ghcr.io/attraccess/wago-cc100-runtime@sha256:${'2'.repeat(64)}`,
  buildId: '3'.repeat(40),
  digest: '4'.repeat(64),
  bytes: 81920,
  manifest: {
    schemaVersion: 1,
    runtime: 'attraccess-wago-cc100',
    runtimeVersion: '0.1.0',
    protocolVersion: '1.0.0',
    hardware: {
      models: ['751-9301'],
      platform: 'linux/arm/v7',
      firmwareBaseline: '31',
      profile: 'cc100-751-9301-fw31-digital-v1',
    },
  },
} as unknown as BuildRuntimeArtifact;
const principal = { userId: 7, authenticationMethod: 'session' as const };
const oldHost = '10.77.0.7',
  newHost = '192.168.2.50',
  fingerprint = `SHA256:${'a'.repeat(43)}`;

describe('SSH MQTT/address changes with disconnected previous destinations', () => {
  let test: WagoTestStorage,
    managed: WagoManagedRuntimeService,
    service: WagoNetworkChangeService,
    context: PluginContext;
  let listener: (message: PluginMqttMessage) => void,
    payloads: Buffer[],
    provision: jest.Mock,
    audit: jest.Mock,
    revoke: jest.Mock;
  let failure: 'host_identity' | 'apply' | 'ack' | null, allowEvidence: boolean, brokerHost: string;
  let wago: {
    getSettings: jest.Mock;
    registerRuntimeStatusHandler: jest.Mock;
    blockRuntime: jest.Mock;
    refreshNetworkConnection: jest.Mock;
  };
  beforeEach(async () => {
    await resetTestFixture(scope);
  });
  afterEach(async () => {
    await managed.onModuleDestroy();
    jest.restoreAllMocks();
    jest.clearAllMocks();
  });
  const scope = {
    get service() {
      return service;
    },
    set service(value: typeof service) {
      service = value;
    },
    get newHost() {
      return newHost;
    },
    get principal() {
      return principal;
    },
    get provision() {
      return provision;
    },
    set provision(value: typeof provision) {
      provision = value;
    },
    get context() {
      return context;
    },
    set context(value: typeof context) {
      context = value;
    },
    get wago() {
      return wago;
    },
    set wago(value: typeof wago) {
      wago = value;
    },
    get payloads() {
      return payloads;
    },
    set payloads(value: typeof payloads) {
      payloads = value;
    },
    get fingerprint() {
      return fingerprint;
    },
    get test() {
      return test;
    },
    set test(value: typeof test) {
      test = value;
    },
    get oldHost() {
      return oldHost;
    },
    get brokerHost() {
      return brokerHost;
    },
    set brokerHost(value: typeof brokerHost) {
      brokerHost = value;
    },
    get audit() {
      return audit;
    },
    set audit(value: typeof audit) {
      audit = value;
    },
    get revoke() {
      return revoke;
    },
    set revoke(value: typeof revoke) {
      revoke = value;
    },
    get failure() {
      return failure;
    },
    set failure(value: typeof failure) {
      failure = value;
    },
    get managed() {
      return managed;
    },
    set managed(value: typeof managed) {
      managed = value;
    },
    get allowEvidence() {
      return allowEvidence;
    },
    set allowEvidence(value: typeof allowEvidence) {
      allowEvidence = value;
    },
    get listener() {
      return listener;
    },
    set listener(value: typeof listener) {
      listener = value;
    },
    get artifact() {
      return artifact;
    },
  };

  it('changes only the stored address using new-IP SSH, without the old IP, broker, heartbeat or credentials', async () => {
    const result = await service.apply(1, { targetHost: newHost, mqttServerId: null }, principal);
    expect(result).toMatchObject({ targetHost: newHost, mqttServerId: 1, operation: { phase: 'completed' } });
    expect(provision).not.toHaveBeenCalled();
    expect(context.mqtt.refreshConnection).not.toHaveBeenCalled();
    expect(wago.blockRuntime).not.toHaveBeenCalled();
    expect(context.getMqttServerConfig).not.toHaveBeenCalled();
    expect(payloads).toEqual([]);
    for (const [access] of jest.mocked(managedSsh).mock.calls)
      expect(access).toMatchObject({ host: newHost, fingerprint: fingerprint });
    expect(await test.tables.commissioningSessions.get(1)).toMatchObject({
      targetHost: newHost,
      mqttServerId: 1,
      state: 'completed',
    });
    const envelope = await test.tables.managedAccess.findOne();
    if (!envelope) throw new Error('Missing managed envelope');
    expect(JSON.parse(context.secrets.decrypt(envelope.encryptedCredentials)).host).toBe(newHost);
  });

  it('rejects an older host before changing broker credentials when shared-connection refresh is unavailable', async () => {
    context.mqtt.refreshConnection = undefined;
    await expect(service.apply(1, { targetHost: newHost, mqttServerId: 2 }, principal)).rejects.toThrow('incomplete');
    expect(provision).not.toHaveBeenCalled();
    expect(payloads).toEqual([]);
    expect(await service.status(1)).toMatchObject({
      mqttServerId: 1,
      targetHost: oldHost,
      operation: { failure: 'host_connection' },
    });
  });

  it.each([1, 2])(
    'refreshes the same server or migrates broker %i using device credentials and consistent associations',
    async (mqttServerId) => {
      if (mqttServerId === 1)
        jest.mocked(context.getMqttServerConfig).mockResolvedValueOnce({
          id: 1,
          name: 'Current server',
          host: 'refreshed-current.test',
          port: 1883,
          useTls: false,
          username: 'admin',
          password: 'broker-management-secret',
          clientId: null,
        });
      const result = await service.apply(1, { targetHost: newHost, mqttServerId }, principal);
      expect(result).toMatchObject({ targetHost: newHost, mqttServerId, operation: { phase: 'completed' } });
      const payload = JSON.parse(payloads[0].toString());
      expect(payload.url).toBe(`mqtt://${mqttServerId === 1 ? 'refreshed-current.test' : brokerHost}:1883`);
      expect(provision).toHaveBeenCalledWith(
        expect.objectContaining({ mqttServerId, identity: 'wago-controller-cc100-1' }),
      );
      expect(context.mqtt.refreshConnection).toHaveBeenCalledWith(mqttServerId);
      expect(await test.tables.controllers.get(1)).toMatchObject({
        mqttServerId,
        credentialMqttServerId: mqttServerId,
        credentialEpoch: payload.credentialEpoch,
        enrollmentId: 42,
        name: 'Workshop',
        lastSequence: '300',
      });
      expect(await test.tables.commissioningSessions.get(1)).toMatchObject({
        mqttServerId,
        targetHost: newHost,
        state: 'completed',
      });
      expect(await test.tables.credentialRotations.get(1)).toMatchObject({
        mqttServerId,
        phase: 'completed',
        credentialEpoch: payload.credentialEpoch,
      });
      expect(result.pendingCredentialRetirements).toBe(mqttServerId === 1 ? 0 : 1);
      expect(JSON.stringify(result) + JSON.stringify(audit.mock.calls)).not.toContain('device-password-secret');
      expect(revoke).not.toHaveBeenCalled();
      expect(wago.refreshNetworkConnection).toHaveBeenCalledWith(1);
    },
  );

  it('rejects a different pinned SSH host key before provisioning or storing a new address', async () => {
    failure = 'host_identity';
    await expect(service.apply(1, { targetHost: newHost, mqttServerId: 2 }, principal)).rejects.toThrow('incomplete');
    expect(provision).not.toHaveBeenCalled();
    expect(await service.status(1)).toMatchObject({
      targetHost: oldHost,
      mqttServerId: 1,
      operation: { failure: 'host_identity' },
    });
  });

  it('recovers interrupted apply after process restart with the exact saved credentials', async () => {
    failure = 'apply';
    await expect(service.apply(1, { targetHost: newHost, mqttServerId: 2 }, principal)).rejects.toThrow('incomplete');
    await expect(managed.assertNetworkSettled(1)).rejects.toThrow('pending');
    expect(await service.status(1)).toMatchObject({ targetHost: oldHost, mqttServerId: 1 });
    failure = null;
    brokerHost = 'subsequent-edit.test';
    const transport = jest.mocked(managedSsh).getMockImplementation();
    if (!transport) throw new Error('Missing SSH fixture');
    jest.mocked(managedSsh).mockImplementation((...args) => {
      if (args[2].startsWith('inspect ')) throw new RuntimeUpdateError('offline'); // Container was deleted before interruption.
      return transport(...args);
    });
    const restarted = new WagoNetworkChangeService(context, managed, wago as unknown as WagoService);
    expect(await restarted.apply(1, null, principal, true)).toMatchObject({
      mqttServerId: 2,
      operation: { phase: 'completed' },
    });
    expect(provision).toHaveBeenCalledTimes(1);
    expect(payloads[1]).toEqual(payloads[0]);
  });

  it('refreshes corrected broker settings after failed verification and retains the replacement across interruption', async () => {
    allowEvidence = false;
    const originalTimeout = setTimeout;
    const timeout = jest
      .spyOn(global, 'setTimeout')
      .mockImplementation((callback, milliseconds, ...args) =>
        originalTimeout(callback, milliseconds === 120_000 ? 1 : milliseconds, ...args),
      );
    const first = service.apply(1, { targetHost: newHost, mqttServerId: 2 }, principal);
    const rejected = expect(first).rejects.toThrow('incomplete');
    await rejected;
    timeout.mockRestore();
    expect((await service.status(1)).operation).toMatchObject({
      phase: 'verifying',
      failure: 'broker_verification',
    });
    const previousDigest = createHash('sha256').update(payloads[0]).digest('hex');
    brokerHost = 'corrected-broker.test';
    provision.mockResolvedValueOnce({
      username: 'wago-controller-cc100-1',
      password: 'replacement-device-secret',
    });
    failure = 'apply';
    const restarted = new WagoNetworkChangeService(context, managed, wago as unknown as WagoService);
    await expect(restarted.apply(1, null, principal, true)).rejects.toThrow('incomplete');
    const replacement = JSON.parse(payloads[1].toString());
    expect(replacement).toMatchObject({
      url: 'mqtt://corrected-broker.test:1883',
      password: 'replacement-device-secret',
      supersededDigest: previousDigest,
    });
    expect(replacement.operationToken).not.toBe(JSON.parse(payloads[0].toString()).operationToken);
    expect(
      jest
        .mocked(managedSsh)
        .mock.calls.some(
          (call) =>
            call[2] ===
            `mqtt-release ${call[0].token} ${previousDigest} ${createHash('sha256').update(payloads[1]).digest('hex')}`,
        ),
    ).toBe(true);
    failure = null;
    allowEvidence = true;
    brokerHost = 'another-edit.test'; // An interrupted recreation must finish its durable replacement first.
    expect(await restarted.apply(1, null, principal, true)).toMatchObject({ operation: { phase: 'completed' } });
    expect(payloads[2]).toEqual(payloads[1]);
    expect(provision).toHaveBeenCalledTimes(2);
    expect(JSON.stringify(await service.status(1)) + JSON.stringify(audit.mock.calls)).not.toContain(
      'replacement-device-secret',
    );
  });

  it('keeps the credentials when the broker does not answer in time before the change, and a retry uses them', async () => {
    jest
      .mocked(context.mqtt.publish)
      .mockRejectedValueOnce(Object.assign(new Error('no answer'), { name: 'MqttAcknowledgementTimeoutError' }));
    await expect(service.apply(1, { targetHost: newHost, mqttServerId: 2 }, principal)).rejects.toThrow('incomplete');
    expect(await service.status(1)).toMatchObject({ targetHost: oldHost, mqttServerId: 1 });
    expect(revoke).not.toHaveBeenCalled();
    expect(await service.apply(1, null, principal, true)).toMatchObject({ operation: { phase: 'completed' } });
    expect(provision).toHaveBeenCalledTimes(1);
    expect(JSON.parse(payloads[payloads.length - 1].toString())).toMatchObject({ password: 'device-password-secret' });
  });

  it('recovers an ambiguous acknowledgement after atomic address and broker commit', async () => {
    failure = 'ack';
    await expect(service.apply(1, { targetHost: newHost, mqttServerId: 2 }, principal)).rejects.toThrow('incomplete');
    expect(await service.status(1)).toMatchObject({
      targetHost: newHost,
      mqttServerId: 2,
      operation: { phase: 'saving' },
    });
    failure = null;
    await service.apply(1, null, principal, true);
    expect(payloads).toHaveLength(1);
    expect(provision).toHaveBeenCalledTimes(1);
    expect(await test.tables.networkChanges.get(1)).toMatchObject({
      phase: 'completed',
    });
  });

  it('rolls the whole binding update back when the device lease is lost inside the transaction', async () => {
    const lease = jest.spyOn(service as unknown as { assertLeaseIn(): Promise<void> }, 'assertLeaseIn');
    lease.mockResolvedValueOnce(undefined).mockRejectedValueOnce(new Error('Controller operation ownership lost'));
    await expect(service.apply(1, { targetHost: newHost, mqttServerId: null }, principal)).rejects.toThrow(
      'incomplete',
    );
    expect(await test.tables.commissioningSessions.get(1)).toMatchObject({ targetHost: oldHost });
    expect(
      JSON.parse(context.secrets.decrypt((await test.tables.managedAccess.get(1))?.encryptedCredentials ?? '')).host,
    ).not.toBe(newHost);
    expect(await service.status(1)).toMatchObject({ targetHost: oldHost });
  });

  it('excludes commissioning, updates, rotation and recovery using the shared device lease', async () => {
    const operations = new WagoDeviceOperations(test.tables.deviceOperations);
    await operations.acquire(fingerprint, 'other-operation', Date.now(), Date.now() + 60000);
    await expect(service.apply(1, { targetHost: newHost, mqttServerId: 2 }, principal)).rejects.toThrow('active');
    expect(jest.mocked(managedSsh)).not.toHaveBeenCalled();
  });

  it('keeps pending changes exclusive after interruption, including a new commissioning session with only the pinned fingerprint', async () => {
    failure = 'apply';
    await expect(service.apply(1, { targetHost: newHost, mqttServerId: 2 }, principal)).rejects.toThrow('incomplete');
    await expect(managed.assertNetworkSettled(1)).rejects.toThrow('pending MQTT/address change');
    await expect(managed.assertNetworkSettled(null, fingerprint)).rejects.toThrow('pending MQTT/address change');
    await expect(managed.assertNetworkSettled(null, `SHA256:${'b'.repeat(43)}`)).resolves.toBeUndefined();
    await expect(managed.assertNetworkSettled(null)).resolves.toBeUndefined();
  });

  it('rejects stale or wrong-broker evidence and does not commit before the authenticated device acknowledgement', async () => {
    allowEvidence = false;
    const result = service.apply(1, { targetHost: newHost, mqttServerId: 2 }, principal);
    for (let i = 0; i < 50 && payloads.length === 0; i++) await new Promise((resolve) => setTimeout(resolve, 10));
    const payload = JSON.parse(payloads[0].toString()),
      topic = `${payload.prefix}/v1/controllers/${payload.hardwareId}/credentials/rotate/ack`;
    const ack = { revision: 1, token: payload.token, credentialEpoch: payload.credentialEpoch, status: 'reconnected' };
    listener({ serverId: 1, topic, payload: Buffer.from(JSON.stringify(ack)) });
    listener({ serverId: 2, topic, payload: Buffer.from(JSON.stringify({ ...ack, token: 'old-token' })) });
    await new Promise((resolve) => setTimeout(resolve, 10));
    expect(await service.status(1)).toMatchObject({ mqttServerId: 1, targetHost: oldHost });
    listener({ serverId: 2, topic, payload: Buffer.from(JSON.stringify(ack)) });
    expect(await result).toMatchObject({ mqttServerId: 2, operation: { phase: 'completed' } });
  });

  it('ignores a network-change acknowledgement over 1 KiB before decoding it', async () => {
    allowEvidence = false;
    const result = service.apply(1, { targetHost: newHost, mqttServerId: 2 }, principal);
    for (let i = 0; i < 50 && payloads.length === 0; i++) await new Promise((resolve) => setTimeout(resolve, 10));
    const payload = JSON.parse(payloads[0].toString()),
      topic = `${payload.prefix}/v1/controllers/${payload.hardwareId}/credentials/rotate/ack`;
    const ack = { revision: 1, token: payload.token, credentialEpoch: payload.credentialEpoch, status: 'reconnected' };
    const oversized = Buffer.from(JSON.stringify({ ...ack, pad: 'x'.repeat(1024) }));
    expect(oversized.length).toBeGreaterThan(1024);
    const toString = jest.spyOn(oversized, 'toString');
    const parse = jest.spyOn(JSON, 'parse');
    try {
      listener({ serverId: 2, topic, payload: oversized });
      expect(toString).not.toHaveBeenCalled();
      expect(parse).not.toHaveBeenCalled();
    } finally {
      parse.mockRestore();
    }
    await new Promise((resolve) => setTimeout(resolve, 10));
    expect(await service.status(1)).toMatchObject({ mqttServerId: 1, targetHost: oldHost });
    listener({ serverId: 2, topic, payload: Buffer.from(JSON.stringify(ack)) });
    expect(await result).toMatchObject({ mqttServerId: 2, operation: { phase: 'completed' } });
  });

  it('keeps previous broker cleanup retryable and does not hide the successful migration', async () => {
    await service.apply(1, { targetHost: newHost, mqttServerId: 2 }, principal);
    await expect(service.retirePreviousCredentials(1, principal)).rejects.toThrow('could not be retired');
    expect(await service.status(1)).toMatchObject({
      operation: { phase: 'completed' },
      pendingCredentialRetirements: 1,
    });
    revoke.mockResolvedValue(undefined);
    expect(await service.retirePreviousCredentials(1, principal)).toMatchObject({
      pendingCredentialRetirements: 0,
    });
  });

  it('clears redundant broker aliases without revoking the active credentials', async () => {
    await service.apply(1, { targetHost: newHost, mqttServerId: 2 }, principal);
    jest.mocked(lookup).mockResolvedValue([{ address: '192.168.4.10', family: 4 }] as never);
    await test.tables.managedAccess.update({ sessionId: 1 }, { state: 'retired' });
    expect(await service.retirePreviousCredentials(1, principal)).toMatchObject({
      pendingCredentialRetirements: 0,
    });
    expect(revoke).not.toHaveBeenCalled();
    await expect(managed.assertRemovable(1)).resolves.toBeUndefined();
  });

  it('retains cleanup when broker DNS address sets only partially overlap', async () => {
    await service.apply(1, { targetHost: newHost, mqttServerId: 2 }, principal);
    jest.mocked(lookup).mockImplementation(
      async (host: string) =>
        [
          { address: '192.168.4.10', family: 4 },
          { address: host === 'unreachable-old.test' ? '192.168.3.10' : '192.168.5.10', family: 4 },
        ] as never,
    );
    await expect(service.retirePreviousCredentials(1, principal)).rejects.toThrow('could not be retired');
    expect(revoke).not.toHaveBeenCalled();
    expect((await service.status(1)).pendingCredentialRetirements).toBe(1);
  });

  it('clears aliases with equivalent DNS address sets regardless of order or mapped IPv4 notation', async () => {
    await service.apply(1, { targetHost: newHost, mqttServerId: 2 }, principal);
    jest.mocked(lookup).mockImplementation(
      async (host: string) =>
        (host === 'unreachable-old.test'
          ? [
              { address: '192.168.4.10', family: 4 },
              { address: '192.168.5.10', family: 4 },
            ]
          : [
              { address: '::ffff:192.168.5.10', family: 6 },
              { address: '192.168.4.10', family: 4 },
            ]) as never,
    );
    expect(await service.retirePreviousCredentials(1, principal)).toMatchObject({
      pendingCredentialRetirements: 0,
    });
    expect(revoke).not.toHaveBeenCalled();
  });

  it('clears duplicate broker hostnames without requiring DNS or revoking credentials', async () => {
    brokerHost = 'unreachable-old.test';
    await service.apply(1, { targetHost: newHost, mqttServerId: 2 }, principal);
    jest.mocked(lookup).mockRejectedValue(new Error('DNS unavailable'));
    expect(await service.retirePreviousCredentials(1, principal)).toMatchObject({
      pendingCredentialRetirements: 0,
    });
    expect(revoke).not.toHaveBeenCalled();
  });

  it('retains ambiguous shared-host retirements for different broker listeners', async () => {
    await service.apply(1, { targetHost: newHost, mqttServerId: 2 }, principal);
    jest.mocked(lookup).mockResolvedValue([{ address: '192.168.4.10', family: 4 }] as never);
    jest.mocked(context.getMqttServerConfig).mockImplementation(async (id) => ({
      id,
      host: 'shared.test',
      name: 'Shared host',
      username: null,
      password: null,
      clientId: null,
      port: id === 1 ? 1883 : 1884,
      useTls: false,
    }));
    await expect(service.retirePreviousCredentials(1, principal)).rejects.toThrow('could not be retired');
    expect(revoke).not.toHaveBeenCalled();
    expect((await service.status(1)).pendingCredentialRetirements).toBe(1);
  });

  it('keeps old-credential retirement available after SSH management has been retired', async () => {
    await service.apply(1, { targetHost: newHost, mqttServerId: 2 }, principal);
    await test.tables.managedAccess.update({ sessionId: 1 }, { state: 'retired' });
    revoke.mockResolvedValue(undefined);
    expect(await service.retirePreviousCredentials(1, principal)).toMatchObject({
      available: false,
      pendingCredentialRetirements: 0,
    });
  });
});

it.each([
  '192.168.1.10;reboot',
  '127.0.0.1',
  '8.8.8.8',
  '169.254.1.1',
  '172.15.0.1',
  '172.32.0.1',
  '10.0.0.999',
  '10.0.00.1',
  '-oProxyCommand=sh',
])('rejects unsafe SSH target %s', (targetHost) => {
  expect(() => networkChangeInput({ targetHost, mqttServerId: 1 })).toThrow();
});

it.each(['10.0.0.1', '172.16.0.1', '172.31.255.254', '192.168.1.10'])(
  'accepts the private address %s',
  (targetHost) => {
    expect(networkChangeInput({ targetHost, mqttServerId: null })).toEqual({ targetHost, mqttServerId: null });
  },
);
it('removes the recovery records of a controller when the controller is deleted', async () => {
  const { tables } = createWagoTestStorage();
  const now = new Date().toISOString();
  await tables.controllers.insert({
    id: 1,
    hardwareId: 'cc100-1',
    trustState: 'claimed',
    pairingCodeHash: 'pin',
    protocolVersion: '1.0.0',
    runtimeVersion: '0.1.0',
    capabilities: '[]',
    lastSeenAt: now,
    createdAt: now,
    updatedAt: now,
  });
  await tables.networkChanges.insert({
    controllerId: 1,
    sessionId: 1,
    fingerprint,
    targetHost: newHost,
    mqttServerId: 2,
    phase: 'applying',
    encryptedPayload: 'encrypted-intent',
    updatedAt: now,
  });
  await tables.mqttCredentialRetirements.insert({ controllerId: 1, mqttServerId: 1 });
  await tables.controllers.delete({ id: 1 });
  expect(await tables.networkChanges.find()).toEqual([]);
  expect(await tables.mqttCredentialRetirements.find()).toEqual([]);
});
