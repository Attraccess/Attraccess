import { lookup } from 'node:dns/promises';
import { ConflictException, NotFoundException } from '@nestjs/common';
import type { WagoAccessService } from '../access/access';
import { loginAccepted } from '../access/access';
import { sessionRow } from '../rows.test-utils';
import { runScript } from '../ssh/session';
import { controller, createWagoServiceFixture } from '../wago-service.test-fixture';
import { WagoControllerBusyError } from './model';
import { WagoRemovalService } from './removal.service';
import type { WagoService } from './service';

jest.mock('node:dns/promises', () => ({ lookup: jest.fn() }));
jest.mock('../ssh/session', () => ({ ...jest.requireActual('../ssh/session'), runScript: jest.fn() }));
jest.mock('../access/access', () => ({ ...jest.requireActual('../access/access'), loginAccepted: jest.fn() }));

const services: WagoService[] = [];
afterEach(() => {
  services.splice(0).forEach((service) => service.onModuleDestroy());
});

const claimed = () => ({ ...controller(), trustState: 'claimed' as const, enrollmentId: null });
const username = `wago-controller-${controller().hardwareId}`;

async function rig(controllers = [claimed()]) {
  const fixture = await createWagoServiceFixture(services, controllers, [], null);
  const revoke = jest.fn().mockResolvedValue(undefined);
  Object.assign(fixture.context, { getMqttServerConfig: jest.fn().mockResolvedValue(null) });
  (fixture.context.getMqttCredentialProvisioning as jest.Mock).mockReturnValue({ revoke });
  const open = jest.fn().mockResolvedValue({ host: '10.0.0.5', user: 'root' });
  const latest = jest.fn().mockResolvedValue({ host: '10.0.0.5', fingerprint: 'SHA256:pinned', state: 'root-key' });
  const removal = new WagoRemovalService(fixture.context, fixture.service, {
    open,
    latest,
  } as unknown as WagoAccessService);
  removal.retryEveryMs = 0;
  return { ...fixture, removal, revoke, open, latest };
}

describe('removing a WAGO controller', () => {
  beforeEach(() => {
    jest.mocked(runScript).mockReset().mockResolvedValue('');
    jest.mocked(loginAccepted).mockReset().mockResolvedValue(true);
  });

  it('gives the controller back with the factory login before it forgets it', async () => {
    const { removal, revoke, test } = await rig();
    await expect(removal.remove(1, false)).resolves.toEqual({ leftoverLogins: [] });
    expect(jest.mocked(runScript).mock.calls[0][1]).toContain('passwd root');
    expect(jest.mocked(loginAccepted).mock.calls.at(-1)?.[0]).toMatchObject({
      user: 'root',
      fingerprint: 'SHA256:pinned',
      auth: { password: 'wago' },
    });
    expect(revoke).toHaveBeenCalledWith(expect.objectContaining({ mqttServerId: 2, username }));
    expect(test.rows('controllers')).toHaveLength(0);
  });

  it.each([
    ['answers with manual instructions', () => Promise.resolve({ instructions: ['Delete the user.'] })],
    ['fails', () => Promise.reject(new Error('broker unavailable'))],
  ])('removes the controller and names the login when the MQTT server %s', async (_case, answer) => {
    const { removal, revoke, context, test } = await rig();
    revoke.mockImplementation(answer);
    (context.getMqttServerConfig as jest.Mock).mockResolvedValue({ name: 'Workshop broker' });
    await expect(removal.remove(1, true)).resolves.toEqual({
      leftoverLogins: [{ server: 'Workshop broker', username }],
    });
    expect(test.rows('controllers')).toHaveLength(0);
    expect(runScript).not.toHaveBeenCalled();
  });

  it('keeps the controller when it cannot be cleaned up, and forced removal still works', async () => {
    const { removal, test } = await rig();
    jest.mocked(runScript).mockRejectedValue(new Error('SECRET'));
    await expect(removal.remove(1, false)).rejects.toThrow('Removal stopped while removing the runtime');
    expect(test.rows('controllers')).toHaveLength(1);
    await removal.remove(1, true);
    expect(test.rows('controllers')).toHaveLength(0);
  });

  it('continues where a removal stopped after the factory login was already back', async () => {
    const { removal, open, test } = await rig();
    open.mockResolvedValue(null);
    await removal.remove(1, false);
    expect(jest.mocked(runScript).mock.calls[0][0]).toMatchObject({ auth: { password: 'wago' } });
    expect(test.rows('controllers')).toHaveLength(0);
  });

  it.each([
    ['keeps the access after a forced removal, which leaves the key on the controller', true],
    ['forgets the access once the controller was given back', false],
  ])('%s', async (_case, force) => {
    const { removal, tables } = await rig();
    await tables.managedAccess.insert({
      sessionId: 3,
      controllerId: 1,
      host: '10.0.0.5',
      fingerprint: 'SHA256:pinned',
      state: 'root-key',
      encryptedCredentials: 'sealed',
    } as never);
    await removal.remove(1, force);
    expect(await tables.managedAccess.find({})).toEqual(
      force ? [expect.objectContaining({ controllerId: null, fingerprint: 'SHA256:pinned' })] : [],
    );
  });

  it('asks for a forced removal when Attraccess has no access to clean up with', async () => {
    const { removal, latest, test } = await rig();
    latest.mockResolvedValue(null);
    await expect(removal.remove(1, false)).rejects.toThrow(ConflictException);
    expect(test.rows('controllers')).toHaveLength(1);
    await removal.remove(1, true);
    expect(test.rows('controllers')).toHaveLength(0);
  });

  it.each(['setup:10.0.0.5', 'SHA256:pinned'])(
    'changes nothing while another operation holds %s',
    async (fingerprint) => {
      const { removal, tables, revoke, open, test } = await rig();
      const taken = { fingerprint, owner: 'another instance', leaseUntil: new Date(Date.now() + 60_000) };
      await tables.deviceOperations.insert(taken);
      const refused = await removal.remove(1, false).catch((error) => error);
      expect(refused).toBeInstanceOf(ConflictException);
      expect(refused.message).toContain('Another controller operation is active');
      for (const touched of [open, revoke, runScript]) expect(touched).not.toHaveBeenCalled();
      expect(test.rows('controllers')).toHaveLength(1);
      expect(await tables.deviceOperations.find({ where: { owner: { isNull: false } } })).toEqual([taken]);
    },
  );

  it('waits for a running setup and reports an unknown controller', async () => {
    const { removal, tables } = await rig();
    await tables.commissioningSessions.insert(sessionRow({ hardwareId: controller().hardwareId, state: 'running' }));
    await expect(removal.remove(1, true)).rejects.toThrow(WagoControllerBusyError);
    await expect(removal.remove(99, true)).rejects.toThrow(NotFoundException);
  });
});

describe('the login a controller leaves behind on its former MQTT server', () => {
  beforeEach(() => {
    jest
      .mocked(lookup)
      .mockReset()
      .mockImplementation((async (address: string) => [{ address, family: 4 }]) as never);
  });
  const former = { name: 'Old broker', host: '10.0.0.1', port: 1883, useTls: false };
  const current = { name: 'New broker', host: '10.0.0.2', port: 1883, useTls: false };
  const moved = async (previous = former) => {
    const fixture = await rig();
    (fixture.context.getMqttServerConfig as jest.Mock).mockImplementation(async (id) =>
      id === 2 ? current : previous,
    );
    return fixture;
  };

  it('is deleted', async () => {
    const { service, revoke, test } = await moved();
    await service.retireLogin(1, 5);
    expect(revoke).toHaveBeenCalledWith(expect.objectContaining({ mqttServerId: 5, username }));
    expect(test.rows('mqttCredentialRetirements')).toHaveLength(0);
  });

  it('is remembered when it cannot be deleted', async () => {
    const { service, revoke, test } = await moved();
    revoke.mockRejectedValue(new Error('broker unavailable'));
    await service.retireLogin(1, 5);
    expect(test.rows('mqttCredentialRetirements')).toMatchObject([{ controllerId: 1, mqttServerId: 5 }]);
  });

  it.each([
    ['another entry of the same broker', { ...current, name: 'Same broker, other entry' }],
    ['another listener of the same host', { ...current, port: 8883 }],
  ])('stays and is no leftover when the former server is %s', async (_case, previous) => {
    const { service, revoke, test } = await moved(previous);
    await service.retireLogin(1, 5);
    expect(revoke).not.toHaveBeenCalled();
    expect(test.rows('mqttCredentialRetirements')).toHaveLength(0);
  });

  it('is only remembered when the names of both servers lead to partly the same addresses', async () => {
    const { service, revoke, test } = await moved({ ...former, host: 'brokers.fixture.invalid' });
    jest.mocked(lookup).mockImplementation((async (host: string) =>
      (host === current.host ? ['10.0.0.2'] : ['10.0.0.1', '10.0.0.2']).map((address) => ({
        address,
        family: 4,
      }))) as never);
    await service.retireLogin(1, 5);
    expect(revoke).not.toHaveBeenCalled();
    expect(test.rows('mqttCredentialRetirements')).toMatchObject([{ controllerId: 1, mqttServerId: 5 }]);
  });

  it('is deleted with the controller, and named when its server refuses', async () => {
    const { removal, service, revoke, test } = await moved();
    await service.rememberLogin(1, 5);
    revoke.mockImplementation(async ({ mqttServerId }) => {
      if (mqttServerId === 5) throw new Error('broker unavailable');
    });
    await expect(removal.remove(1, true)).resolves.toEqual({ leftoverLogins: [{ server: 'Old broker', username }] });
    expect(revoke.mock.calls.map(([login]) => login.mqttServerId)).toEqual([2, 5]);
    expect(test.rows('controllers')).toHaveLength(0);
    expect(test.rows('mqttCredentialRetirements')).toHaveLength(0);
  });
});
