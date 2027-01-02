import { runScript as runSshScript, type SshTarget } from '../ssh/session';
import { WagoSshError } from '../ssh/ssh-errors';
import { createWagoTestStorage } from '../storage/testing';
import { WagoAccessService } from './access';

const accepted = { passwords: new Set<string>(), keys: true };
const lines: Array<{ user: string; line: string }> = [];

jest.mock('../ssh/session', () => ({
  ...jest.requireActual<typeof import('../ssh/session')>('../ssh/session'),
  runScript: jest.fn(async (target: SshTarget) => {
    const allowed = 'privateKey' in target.auth ? accepted.keys : accepted.passwords.has(target.auth.password);
    if (!allowed) {
      const { WagoSshError: Refused } = jest.requireActual<typeof import('../ssh/ssh-errors')>('../ssh/ssh-errors');
      throw new Refused('authentication');
    }
    return '';
  }),
  sendLine: jest.fn(async (target: SshTarget, line: string) => {
    lines.push({ user: target.user, line });
    // The restricted account of earlier versions turns root password login on again.
    accepted.passwords.add('recovery');
    return '';
  }),
}));

const runScript = jest.mocked(runSshScript);
const PRINCIPAL = { userId: 1, source: 'session' } as never;

describe('stored controller access', () => {
  let storage: ReturnType<typeof createWagoTestStorage>;
  let record: jest.Mock;
  let service: WagoAccessService;

  beforeEach(() => {
    accepted.passwords = new Set();
    accepted.keys = true;
    lines.length = 0;
    storage = createWagoTestStorage();
    record = jest.fn(async () => ({ status: 'recorded' }));
    service = new WagoAccessService({
      storage: storage.storage,
      persistence: storage.persistence,
      secrets: { encrypt: (value: string) => value, decrypt: (value: string) => value },
      audit: { record },
    } as never);
  });

  async function stored(secrets: Record<string, string>) {
    await storage.tables.managedAccess.insert({
      sessionId: 3,
      controllerId: 7,
      host: '10.0.0.7',
      fingerprint: 'SHA256:fixture',
      state: 'root-key',
      encryptedCredentials: JSON.stringify(secrets),
    } as never);
    const row = await service.latest(7);
    if (!row) throw new Error('not stored');
    return row;
  }

  it('gets in with the key, and with the root password when the key is gone', async () => {
    const row = await stored({ privateKey: 'key', rootPassword: 'console', hardwareId: 'cc100' });
    await expect(service.open(row, '10.0.0.8')).resolves.toMatchObject({
      host: '10.0.0.8',
      fingerprint: 'SHA256:fixture',
      auth: { privateKey: 'key' },
    });
    accepted.keys = false;
    await expect(service.open(row, '10.0.0.8')).resolves.toBeNull();
    accepted.passwords.add('console');
    await expect(service.open(row, '10.0.0.8')).resolves.toMatchObject({ auth: { password: 'console' } });
    expect(lines).toEqual([]);
  });

  it('has the restricted account of an earlier version hand root login back', async () => {
    const row = await stored({ privateKey: 'key', recoveryPassword: 'recovery', token: 't0ken', hardwareId: 'cc100' });
    await expect(service.open(row, row.host)).resolves.toMatchObject({ user: 'root', auth: { password: 'recovery' } });
    expect(lines).toEqual([{ user: 'attraccess', line: 'access-restore t0ken' }]);
  });

  it('does not take a controller it cannot reach for one that refuses the access', async () => {
    const row = await stored({ privateKey: 'key', rootPassword: 'console', hardwareId: 'cc100' });
    runScript.mockRejectedValueOnce(new WagoSshError('unreachable'));
    await expect(service.open(row, row.host)).rejects.toMatchObject({ failure: 'unreachable' });
  });

  it('shows the recovery password of a controller set up by an earlier version', async () => {
    await stored({ privateKey: 'key', recoveryPassword: 'recovery', token: 't0ken', hardwareId: 'cc100' });
    await storage.tables.managedAccess.update({ sessionId: 3 }, { state: 'managed' });
    await expect(service.rootPassword(7, PRINCIPAL)).resolves.toEqual({ password: 'recovery' });
  });

  it('shows the root password only with a record of it', async () => {
    await expect(service.rootPassword(7, PRINCIPAL)).rejects.toThrow('No root password is stored');
    await stored({ privateKey: 'key', rootPassword: 'console', hardwareId: 'cc100' });
    await expect(service.rootPassword(7, PRINCIPAL)).resolves.toEqual({ password: 'console' });
    expect(record.mock.calls.map(([entry]) => entry.outcome)).toEqual(['attempted', 'succeeded']);
    expect(JSON.stringify(record.mock.calls)).not.toContain('console');
    record.mockResolvedValue({ status: 'failed' });
    await expect(service.rootPassword(7, PRINCIPAL)).rejects.toThrow('audit log is unavailable');
  });

  describe('at the end of a setup', () => {
    const session = { id: 3, targetHost: '10.0.0.7', hostKeyFingerprint: 'SHA256:fixture', hardwareId: 'cc100' };
    const setupLogin: SshTarget = {
      host: '10.0.0.7',
      fingerprint: 'SHA256:fixture',
      user: 'root',
      auth: { privateKey: 'temporary setup key' },
    };
    const MINUTE = 60_000;

    beforeEach(() => jest.useFakeTimers({ doNotFake: ['nextTick', 'setImmediate', 'queueMicrotask'] }));
    afterEach(() => jest.useRealTimers());

    /** Hardens the controller; `restarted` is what its SSH service accepts once the script ran. */
    function harden(restarted: (password: string) => void = () => undefined) {
      const atScript = { script: '', rows: [] as Awaited<ReturnType<typeof storage.tables.managedAccess.find>> };
      runScript.mockImplementationOnce(async (_target, script) => {
        Object.assign(atScript, { script, rows: await storage.tables.managedAccess.find({}) });
        restarted(/^password='(.*)'$/m.exec(script)?.[1] ?? '');
        return '';
      });
      const result = service.harden(session, 7, setupLogin).catch((error: Error) => error);
      return { atScript, result };
    }
    const row = () => storage.tables.managedAccess.get(3);

    it('stores the new secrets before the controller gets them, and is ready once only the key gets in', async () => {
      const { atScript, result } = harden(() => {
        // The SSH service restarts: it does not answer at first.
        runScript.mockRejectedValueOnce(new WagoSshError('refused'));
      });
      await jest.advanceTimersByTimeAsync(MINUTE);
      const login = (await result) as SshTarget;
      const [stored] = atScript.rows;
      expect(stored).toMatchObject({ sessionId: 3, controllerId: 7, state: 'hardening' });
      const secrets = service.secrets(stored);
      expect(atScript.script).toContain(`password='${secrets?.rootPassword}'`);
      expect(login).toMatchObject({ user: 'root', auth: { privateKey: secrets?.privateKey } });
      expect(await row()).toEqual({ ...stored, state: 'root-key' });
    });

    it.each([
      ['the new password still gets in over SSH', (password: string) => void accepted.passwords.add(password)],
      ['the new key is refused', () => void (accepted.keys = false)],
    ])('is not ready while %s', async (_case, restarted) => {
      const { result } = harden(restarted);
      await jest.advanceTimersByTimeAsync(5 * MINUTE);
      expect(await row()).toMatchObject({ state: 'hardening' });
      await jest.advanceTimersByTimeAsync(2 * MINUTE);
      await expect(result).resolves.toMatchObject({ message: 'SSH access could not be secured' });
      expect(await row()).toMatchObject({ state: 'hardening' });
    });

    it('keeps the new secrets when the script fails: the controller may have them already', async () => {
      const failed = new WagoSshError('connection-lost');
      runScript.mockRejectedValueOnce(failed);
      await expect(service.harden(session, 7, setupLogin)).rejects.toBe(failed);
      const stored = await row();
      expect(stored?.state).toBe('hardening');
      expect(stored && service.secrets(stored)).toMatchObject({ rootPassword: expect.any(String) });
    });
  });
});
