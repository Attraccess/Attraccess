import { PluginContext } from '@attraccess/plugins-backend-sdk';
import { createHash } from 'node:crypto';
import { BuildRuntimeArtifact } from '../../artifacts/build';
import { WagoCommissioningReadiness } from '../../readiness/readiness';
import type { WagoCommissioningSessionRow } from '../../../storage';
import type { WagoTestStorage } from '../../../storage/testing';
import { managedHostHelper } from './helper';
import { MANAGED_HELPER_PROTOCOL, signInstaller } from './installer';
import { WagoManagedRuntimeService } from '../service';
import { required, resetTestFixture, seedClaimedController, storedEnvelope } from '../setup.test-fixture';
import { managedSsh } from '../transport/ssh';
import { WagoRuntimeArtifactsService } from '../../artifacts/service';
import { WagoService } from '../../../controllers/service';

const artifact: BuildRuntimeArtifact = {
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
    image: `ghcr.io/attraccess/wago-cc100-runtime@sha256:${'2'.repeat(64)}`,
    hardware: {
      models: ['751-9301'],
      platform: 'linux/arm/v7',
      firmwareBaseline: '31',
      profile: 'cc100-751-9301-fw31-digital-v1',
    },
  },
};

const principal = { userId: 7, authenticationMethod: 'session' as const };

jest.mock('../../../controllers/service', () => ({ WagoService: class {} }));

jest.mock('../../artifacts/service', () => ({ WagoRuntimeArtifactsService: class {} }));

jest.mock('../../readiness/readiness', () => ({ WagoCommissioningReadiness: class {} }));

jest.mock('../transport/ssh', () => ({ ...jest.requireActual('../transport/ssh'), managedSsh: jest.fn() }));

jest.mock('../root-login', () => {
  // One fixture answers both questions: does root get in, and may it still get in.
  const probe = jest.fn();
  return { rootLoginAccepted: probe, rootLoginOpen: probe, runAsRoot: jest.fn() };
});

describe('managed cutover and reboot evidence', () => {
  let store: WagoTestStorage;

  let service: WagoManagedRuntimeService;

  let encrypt: jest.Mock;

  let decrypt: jest.Mock;

  let audit: jest.Mock;

  let rootProbe: jest.Mock;

  let context: PluginContext;

  const session = (id = 1) =>
    ({
      id,
      targetHost: '10.77.0.7',
      hostKeyFingerprint: `SHA256:${'a'.repeat(43)}`,
      hardwareId: `cc100-${id}`,
    }) as WagoCommissioningSessionRow;

  beforeEach(async () => {
    await resetTestFixture(scope);
  });

  afterEach(async () => {
    await service.onModuleDestroy();
    await new Promise(setImmediate);
    jest.clearAllMocks();
  });

  const scope = {
    get context() {
      return context;
    },
    set context(value: typeof context) {
      context = value;
    },
    get service() {
      return service;
    },
    set service(value: typeof service) {
      service = value;
    },
    get artifact() {
      return artifact;
    },
    get store() {
      return store;
    },
    set store(value: typeof store) {
      store = value;
    },
    get decrypt() {
      return decrypt;
    },
    set decrypt(value: typeof decrypt) {
      decrypt = value;
    },
    get session() {
      return session;
    },
    get rootProbe() {
      return rootProbe;
    },
    set rootProbe(value: typeof rootProbe) {
      rootProbe = value;
    },
    get principal() {
      return principal;
    },
    get encrypt() {
      return encrypt;
    },
    set encrypt(value: typeof encrypt) {
      encrypt = value;
    },
    get audit() {
      return audit;
    },
    set audit(value: typeof audit) {
      audit = value;
    },
  };

  /** A controller whose setup has its managed access verified, with SSH still open. */
  async function enrolled() {
    await seedClaimedController(store);
    await service.enrol(session(), async () => 'OK\n', new AbortController().signal);
    await store.tables.managedAccess.update({ sessionId: 1 }, { controllerId: 1 });
  }

  const commands = () => jest.mocked(managedSsh).mock.calls.map((call) => call[2].split(' ')[0]);

  /** A controller answering the SSH-policy commands; root login stops working once the policy is cut over. */
  function controller(
    accessStatus: string,
    override: (command: string) => Promise<string> | undefined = () => undefined,
  ) {
    let boot = 1;
    rootProbe.mockResolvedValue(accessStatus === 'open');
    jest.mocked(managedSsh).mockClear();
    jest.mocked(managedSsh).mockImplementation(async (_access, _key, header) => {
      const [command, argument] = header.split(' ');
      const answer = override(command);
      if (answer) return answer;
      if (command === 'access-status') return `${accessStatus}\n`;
      if (command === 'access-cutover') rootProbe.mockResolvedValue(false);
      if (command === 'access-boot') return `00000000-0000-4000-8000-00000000000${boot}\n`;
      if (command === 'access-reboot') boot = 2;
      return command === 'proof' ? `OK ${argument}\n` : 'OK\n';
    });
  }

  const secure = () => service.secure(1, new AbortController().signal);
  const accessState = async () => required(await store.tables.managedAccess.get(1)).state;

  it('commits the hardened SSH policy only after it held across a reboot', async () => {
    await enrolled();
    controller('open');
    await secure();
    expect(commands().indexOf('access-cutover')).toBeLessThan(commands().indexOf('access-reboot'));
    expect(commands().indexOf('access-reboot')).toBeLessThan(commands().indexOf('access-commit'));
    expect(commands().filter((command) => command === 'access-boot')).toHaveLength(2);
    expect(await accessState()).toBe('managed');
  }, 20_000);

  it('only proves the policy of a controller that already committed it', async () => {
    await enrolled();
    controller('committed');
    await secure();
    expect(commands()).toEqual(['access-status', 'proof', 'access-policy', 'proof']);
    expect(await accessState()).toBe('managed');
  });

  it('rolls back an SSH change nobody confirmed and fails', async () => {
    await enrolled();
    controller('cutover');
    await expect(secure()).rejects.toThrow('rolled back');
    expect(commands()).toEqual(['access-status', 'access-restore']);
    expect(await accessState()).not.toBe('managed');
  });

  it('does not change the SSH policy without a working root login to recover with', async () => {
    await enrolled();
    controller('open');
    rootProbe.mockResolvedValue(false);
    await expect(secure()).rejects.toThrow('Root recovery path is unverified');
    expect(commands()).not.toContain('access-cutover');
  });

  it.each([
    ['the policy is not the hardened one', 'access-policy', 'Managed SSH policy is unverified'],
    ['the boot identity is unreadable', 'access-boot', 'Controller boot identity unavailable'],
  ])(
    'never commits when %s',
    async (_case, broken, message) => {
      await enrolled();
      controller('open', (command) => (command === broken ? Promise.resolve('FAILED\n') : undefined));
      await expect(secure()).rejects.toThrow(message);
      expect(commands()).not.toContain('access-commit');
      expect(await accessState()).not.toBe('managed');
    },
    20_000,
  );

  it.each(['pending', 'retiring', 'retired'])('refuses %s access before contacting the controller', async (state) => {
    await enrolled();
    await store.tables.managedAccess.update({ sessionId: 1 }, { state: state as never });
    jest.mocked(managedSsh).mockClear();
    await expect(secure()).rejects.toThrow('No managed access to secure');
    expect(managedSsh).not.toHaveBeenCalled();
  });

  it('keeps the installed image as the required one under a newer server runtime', async () => {
    await enrolled();
    await store.tables.managedAccess.update({ sessionId: 1 }, { state: 'managed' });
    const oldImage = `sha256:${'0'.repeat(64)}`;
    service['heartbeats'].set(1, {
      imageId: oldImage,
      streamId: 'boot',
      timestamp: Date.now(),
      receivedAt: Date.now(),
    });
    const policy = jest.fn();
    service['wago'].setRuntimePolicy = policy;
    await service.confirmRuntime(1);
    expect(policy).toHaveBeenLastCalledWith(1, oldImage, oldImage, undefined);
  });

  it.each(['fresh', 'stale', 'missing'] as const)(
    'updates with the bound SSH identity and a %s prior heartbeat after server restart',
    async (priorHeartbeat) => {
      await service.enrol(session(), async () => 'OK\n', new AbortController().signal);
      const now = new Date().toISOString();
      const current = await seedClaimedController(store);
      for (const [id, state] of [
        [1, 'completed'],
        [2, 'stopped'],
      ] as const)
        await store.tables.commissioningSessions.insert({
          ...session(id),
          hardwareId: current.hardwareId,
          mqttServerId: 7,
          firmwareBaseline: '31',
          state,
          initiatingPrincipal: JSON.stringify(principal),
          auditLog: '[]',
          createdAt: now,
          updatedAt: now,
        });
      await store.tables.managedAccess.update({ sessionId: 1 }, { controllerId: 1, state: 'managed' });
      const envelope = await storedEnvelope(store);
      const credentials = JSON.parse(decrypt(envelope));
      await service.onModuleDestroy();
      let heartbeat: Parameters<WagoService['registerRuntimeStatusHandler']>[0] = () => undefined;
      let boot = '00000000-0000-4000-8000-000000000001';
      let sequence = 1;
      let policyConfirmed = false;
      const restarted = new WagoManagedRuntimeService(
        service['context'],
        {
          registerRuntimeStatusHandler: (handler) => {
            heartbeat = handler;
          },
          setRuntimePolicy: async (_id: number, desired: string, observed: string) => {
            policyConfirmed = desired === observed;
          },
          getSettings: async () => ({ operationalPrefix: 'attraccess/wago' }),
        } as WagoService,
        {
          current: async () => artifact,
          acquire: async () => ({ path: '/mock/build-owned-bundle', cleanup: jest.fn() }),
        } as unknown as WagoRuntimeArtifactsService,
        {
          observe: () => ({
            timestamp: Date.now(),
            streamId: boot,
            sequence,
            revision: 1,
            contentHash: 'a'.repeat(64),
            connected: true,
            configurationAccepted: true,
            hardwareAvailable: true,
            ready: policyConfirmed,
          }),
        } as unknown as WagoCommissioningReadiness,
      );
      let installed = '0'.repeat(64);
      const oldImage = `sha256:${'0'.repeat(64)}`;
      jest.mocked(managedSsh).mockImplementation(async (_access, key, header, _signal, payload) => {
        expect(key).toBe(credentials.privateKey);
        if (header.startsWith('inspect ')) return `${MANAGED_HELPER_PROTOCOL}\n${installed}\n${oldImage} true\n`;
        if (header.startsWith('installer-publish ')) {
          const source = (payload as Buffer).toString();
          expect(source).toBe(managedHostHelper(artifact));
          installed = createHash('sha256').update(source).digest('hex');
          expect(header).toBe(
            `installer-publish ${credentials.token} ${installed} ${Buffer.byteLength(source)} ${signInstaller(credentials.installerPrivateKey, credentials.token, source)}`,
          );
        }
        if (header.startsWith('activate ')) {
          policyConfirmed = false;
          await new Promise((resolve) => setTimeout(resolve, 5));
          boot = '00000000-0000-4000-8000-000000000002';
          heartbeat(1, {
            imageId: artifact.imageId,
            streamId: boot,
            sequence: ++sequence,
            timestamp: Date.now(),
            receivedAt: Date.now(),
          });
        }
        return 'OK\n';
      });
      rootProbe.mockClear();
      restarted.onApplicationBootstrap();
      if (priorHeartbeat === 'fresh') {
        heartbeat(1, { imageId: oldImage, streamId: boot, sequence, timestamp: Date.now(), receivedAt: Date.now() });
      } else if (priorHeartbeat === 'stale') {
        restarted['heartbeats'].set(1, {
          imageId: oldImage,
          streamId: boot,
          timestamp: Date.now() - 120_000,
          receivedAt: Date.now() - 120_000,
        });
      }
      try {
        for (let attempt = 0; attempt < 100; attempt++) {
          const status = await restarted.status(1);
          if (status.update?.phase === 'current' && status.update.token === null) break;
          await new Promise((resolve) => setTimeout(resolve, 20));
        }
        expect(await restarted.status(1)).toMatchObject({
          management: 'managed',
          runtime: {
            runningVersion: current.runtimeVersion,
            runningImageId: artifact.imageId,
            desiredVersion: artifact.manifest.runtimeVersion,
            desiredImageId: artifact.imageId,
          },
          update: {
            phase: 'current',
            token: null,
            desiredImageId: artifact.imageId,
            previousRuntimeVersion: current.runtimeVersion,
            desiredRuntimeVersion: artifact.manifest.runtimeVersion,
          },
        });
        expect(rootProbe).not.toHaveBeenCalled();
        expect(jest.mocked(managedSsh).mock.calls.map((call) => call[2].split(' ')[0])).toEqual(
          expect.arrayContaining(['installer-publish', 'stage', 'activate', 'accept', 'acknowledge']),
        );
        expect(await storedEnvelope(store)).toBe(envelope);
      } finally {
        await restarted.onModuleDestroy();
        await new Promise(setImmediate);
      }
    },
  );

  it.each([
    'previous boot',
    'heartbeat before activation',
    'delivery before activation',
    'state before activation',
    'wrong image',
    'wrong state boot',
    'not ready',
    'unknown activation',
    'wrong activation target',
  ])('rejects %s as replacement readiness without relying on a live old runtime', async (invalidProof) => {
    await service.enrol(session(), async () => 'OK\n', new AbortController().signal);
    await seedClaimedController(store, { protocolVersion: '1.0.0', runtimeVersion: '0.2.0' });
    await store.tables.managedAccess.update({ sessionId: 1 }, { controllerId: 1, state: 'managed' });
    const oldBoot = '00000000-0000-4000-8000-000000000001';
    const newBoot = '00000000-0000-4000-8000-000000000002';
    if (invalidProof === 'previous boot') {
      service['heartbeats'].set(1, {
        imageId: `sha256:${'0'.repeat(64)}`,
        streamId: oldBoot,
        timestamp: Date.now() - 120_000,
        receivedAt: Date.now() - 120_000,
      });
    }
    const host = service['updateHost']();
    const token = 'a'.repeat(32);
    const signal = new AbortController().signal;
    const beforeActivation = Date.now() - 1;
    await host.activate(1, token, artifact, signal);
    const fresh = Date.now() + 1000;
    const imageId = invalidProof === 'wrong activation target' ? `sha256:${'9'.repeat(64)}` : artifact.imageId;
    const streamId = invalidProof === 'previous boot' ? oldBoot : newBoot;
    service['heartbeats'].set(1, {
      imageId: invalidProof === 'wrong image' ? `sha256:${'0'.repeat(64)}` : imageId,
      streamId,
      timestamp: invalidProof === 'heartbeat before activation' ? beforeActivation : fresh,
      receivedAt: invalidProof === 'delivery before activation' ? beforeActivation : fresh,
    });
    const observe = jest.fn(() => ({
      timestamp: invalidProof === 'state before activation' ? beforeActivation : fresh,
      streamId: invalidProof === 'wrong state boot' ? oldBoot : streamId,
      sequence: 1,
      revision: 1,
      contentHash: 'a'.repeat(64),
      connected: true,
      configurationAccepted: true,
      hardwareAvailable: true,
      ready: invalidProof !== 'not ready',
    }));
    service['readiness'].observe = observe;
    clearInterval(service['timer']);
    service['timer'] = undefined;
    jest.useFakeTimers({ doNotFake: ['setImmediate', 'nextTick'] });
    jest.setSystemTime(fresh);
    try {
      const result = expect(
        host.verify(
          1,
          invalidProof === 'unknown activation' ? 'b'.repeat(32) : token,
          imageId,
          beforeActivation - 60_000,
          signal,
        ),
      ).rejects.toMatchObject({ failure: 'readiness' });
      // Storage completes outside the fake clock. Wait for the first readiness
      // observation before advancing the verification deadline.
      while (!observe.mock.calls.length) {
        await new Promise(setImmediate);
      }
      await jest.advanceTimersByTimeAsync(120_000);
      await result;
    } finally {
      jest.useRealTimers();
    }
  });
});
