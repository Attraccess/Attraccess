import { createHash } from 'node:crypto';
import { WagoManagedRuntimeService } from './service';
import { resetTestFixture, required, seedClaimedController, type ManagedRuntimeFixture } from './setup.test-fixture';
import { managedSsh } from './transport/ssh';
import { managedHostHelper } from './provisioning/helper';
import { MANAGED_HELPER_PROTOCOL } from './provisioning/installer';
import { runAsRoot } from './root-login';

jest.mock('../../controllers/service', () => ({ WagoService: class {} }));
jest.mock('../artifacts/service', () => ({ WagoRuntimeArtifactsService: class {} }));
jest.mock('../readiness/readiness', () => ({ WagoCommissioningReadiness: class {} }));
jest.mock('./root-login', () => ({
  rootLoginAccepted: jest.fn(),
  rootLoginOpen: jest.fn(async () => false),
  runAsRoot: jest.fn(),
}));
jest.mock('./transport/ssh', () => ({ ...jest.requireActual('./transport/ssh'), managedSsh: jest.fn() }));

describe('decommissioning a managed controller', () => {
  let service: WagoManagedRuntimeService;
  let scope: ManagedRuntimeFixture;
  let recoveryPassword: string;
  let execute: jest.Mock;
  const guard = () => ({
    assertOwned: jest.fn(async () => undefined),
    signal: new AbortController().signal,
    deadline: Date.now() + 60_000,
  });
  const access = async () => required(await scope.store.tables.managedAccess.get(1));
  /** What the fixture's controller currently accepts for root. */
  let rootPassword: string | null;
  /** Digest of the SSH helper installed on the fixture's controller, and whether it accepts an update. */
  let installedHelper: string;
  let helperUpdates: boolean;
  const currentHelper = () => createHash('sha256').update(managedHostHelper(scope.artifact)).digest('hex');

  beforeEach(async () => {
    const now = new Date().toISOString();
    scope = {
      principal: { userId: 7, authenticationMethod: 'session' },
      session: () => ({
        id: 1,
        hardwareId: 'cc100-1',
        targetHost: '10.77.0.2',
        hostKeyFingerprint: `SHA256:${'a'.repeat(43)}`,
        createdAt: now,
        updatedAt: now,
      }),
      artifact: {
        imageId: `sha256:${'1'.repeat(64)}`,
        image: `ghcr.io/attraccess/wago-cc100-runtime@sha256:${'2'.repeat(64)}`,
        buildId: '3'.repeat(40),
        digest: '4'.repeat(64),
        bytes: 81920,
        manifest: {
          runtimeVersion: '0.1.0',
          hardware: { profile: 'cc100-751-9301-fw31-digital-v1' },
        },
      },
    } as unknown as ManagedRuntimeFixture;
    await resetTestFixture(scope);
    service = scope.service;
    await service.enrol(scope.session(), async () => 'OK\n', new AbortController().signal);
    await scope.store.tables.managedAccess.update({ sessionId: 1 }, { controllerId: 1, state: 'managed' });
    recoveryPassword = (await service.recoverPassword(1, scope.principal)).password;
    rootPassword = recoveryPassword;
    scope.rootProbe.mockImplementation(async (_host, _pin, password) => password === rootPassword);
    execute = jest.mocked(runAsRoot) as jest.Mock;
    execute.mockReset().mockImplementation(async (_host, _pin, password: string, script: string) => {
      if (password !== rootPassword) throw new Error('authentication failed');
      if (script.includes('passwd root')) rootPassword = 'wago';
      return 'OK\n';
    });
    installedHelper = currentHelper();
    helperUpdates = true;
    jest.mocked(managedSsh).mockReset();
    jest.mocked(managedSsh).mockImplementation(async (_access, _key, header) => {
      if (header.startsWith('inspect '))
        return `${MANAGED_HELPER_PROTOCOL}\n${installedHelper}\nsha256:${'5'.repeat(64)} true\n`;
      if (header.startsWith('installer-publish ')) {
        if (!helperUpdates) return 'ERR\n';
        installedHelper = header.split(' ')[2];
      }
      return 'OK\n';
    });
  });

  const steps = () =>
    execute.mock.calls.map(([, , password, script]: string[]) => [
      password === 'wago' ? 'stock' : 'recovery',
      script.includes('docker image rm')
        ? 'runtime'
        : script.includes('userdel')
          ? 'management'
          : script.includes('passwd root')
            ? 'password'
            : 'verification',
    ]);

  it('restores bootstrap SSH, cleans up and verifies with the stock password', async () => {
    jest.useFakeTimers({ advanceTimers: true });
    try {
      await service.decommission(1, guard());
    } finally {
      jest.useRealTimers();
    }
    // The helper is checked first, so the restore runs the current version's script.
    expect(jest.mocked(managedSsh).mock.calls.map((call) => call[2])).toEqual([
      expect.stringMatching(/^inspect [a-f0-9]{32}$/),
      expect.stringMatching(/^access-restore [a-f0-9]{32}$/),
    ]);
    expect(steps()).toEqual([
      ['recovery', 'runtime'],
      ['recovery', 'management'],
      ['recovery', 'password'],
      ['stock', 'verification'],
    ]);
    expect((await access()).state).toBe('retiring');
  }, 20_000);

  it('replaces an outdated SSH restore helper before it restores bootstrap SSH', async () => {
    installedHelper = '6'.repeat(64);
    jest.useFakeTimers({ advanceTimers: true });
    try {
      await service.decommission(1, guard());
    } finally {
      jest.useRealTimers();
    }
    expect(jest.mocked(managedSsh).mock.calls.map((call) => call[2].split(' ')[0])).toEqual([
      'inspect',
      'installer-publish',
      'inspect',
      'access-restore',
    ]);
    expect(installedHelper).toBe(currentHelper());
    expect(steps()).toHaveLength(4);
  }, 20_000);

  it('stops before changing anything when an outdated SSH restore helper cannot be replaced', async () => {
    installedHelper = '6'.repeat(64);
    helperUpdates = false;
    await expect(service.decommission(1, guard())).rejects.toThrow(
      /Removal stopped while updating the SSH restore helper\..*Force delete \(the CC100 may then need a factory reset\)\.$/,
    );
    expect(jest.mocked(managedSsh).mock.calls.map((call) => call[2])).not.toContainEqual(
      expect.stringMatching(/^access-restore /),
    );
    expect(execute).not.toHaveBeenCalled();
    expect((await access()).state).toBe('managed');
  });

  it('repeats every step on a controller an earlier attempt already cleaned up', async () => {
    jest.mocked(managedSsh).mockRejectedValue(new Error('the managed account is gone'));
    rootPassword = 'wago';
    await service.decommission(1, guard());
    expect(steps().map(([password]: string[]) => password)).toEqual(['stock', 'stock', 'stock', 'stock']);
  });

  it('changes nothing and keeps the previous state when the controller cannot be reached', async () => {
    jest.mocked(managedSsh).mockRejectedValue(new Error('offline'));
    rootPassword = null;
    await expect(service.decommission(1, guard())).rejects.toThrow('restoring bootstrap SSH access');
    expect(execute).not.toHaveBeenCalled();
    expect((await access()).state).toBe('managed');
  });

  it('stops at the failing step, names it and offers force delete', async () => {
    jest.mocked(managedSsh).mockRejectedValue(new Error('already restored'));
    execute.mockImplementation(async (_host, _pin, _password, script: string) => {
      if (script.includes('userdel')) throw new Error('busy');
      return 'OK\n';
    });
    await expect(service.decommission(1, guard())).rejects.toThrow(
      /Removal stopped while removing the managed SSH user and keys\..*Force delete.*The CC100 may already be partly cleaned up\.$/,
    );
    expect(steps().map(([, step]: string[]) => step)).toEqual(['runtime', 'management']);
    expect((await access()).state).toBe('retiring');
  });

  it('refuses a controller without managed access and says that only force delete helps', async () => {
    await expect(service.decommission(2, guard())).rejects.toThrow(
      'This controller has no managed SSH access, so Attraccess cannot clean up the CC100. Use Force delete;',
    );
    expect(execute).not.toHaveBeenCalled();
  });
});

describe('removing a managed controller from Attraccess', () => {
  let scope: ManagedRuntimeFixture;

  beforeEach(async () => {
    scope = {
      principal: { userId: 7, authenticationMethod: 'session' },
      session: () => ({ id: 1, hardwareId: 'cc100-1', hostKeyFingerprint: `SHA256:${'a'.repeat(43)}` }),
    } as unknown as ManagedRuntimeFixture;
    await resetTestFixture(scope);
    await seedClaimedController(scope.store);
  });

  it('is blocked by a pending MQTT/address change', async () => {
    await scope.store.tables.networkChanges.insert({
      controllerId: 1,
      sessionId: 1,
      fingerprint: scope.session().hostKeyFingerprint,
      targetHost: '10.77.0.8',
      mqttServerId: null,
      phase: 'applying',
      failure: null,
      updatedAt: new Date().toISOString(),
    });
    await expect(scope.service.assertRemovable(1)).rejects.toThrow('pending MQTT/address change');
    await scope.store.tables.networkChanges.update({ controllerId: 1 }, { phase: 'completed' });
    await expect(scope.service.assertRemovable(1)).resolves.toBeUndefined();
  });

  it('drops the runtime update state of the removed controller', async () => {
    await scope.store.tables.runtimeUpdates.insert({ controllerId: 1, metadata: '{"token":"t"}' });
    await scope.service.retire(1);
    expect(await scope.store.tables.runtimeUpdates.get(1)).toBeNull();
  });
});
