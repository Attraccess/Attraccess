import type { SshTarget } from '../ssh/session';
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
    const { runScript } = jest.requireMock('../ssh/session') as { runScript: jest.Mock };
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
});
