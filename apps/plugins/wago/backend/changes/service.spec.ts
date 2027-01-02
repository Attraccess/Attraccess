import { BadRequestException } from '@nestjs/common';
import { CC100_DIGITAL_PROFILE_ID } from '../../shared/hardware-profile';
import { WagoSshError } from '../ssh/ssh-errors';
import { createWagoTestStorage } from '../storage/testing';
import { switchStatusScript } from './device-scripts';
import { WagoChangeService } from './service';

/** What the fixture controller answers when asked how its switch ended; `token` stands for the running change's. */
const controller = { status: 'idle', scripts: [] as string[] };
let runningToken: () => Promise<string>;

jest.mock('../ssh/session', () => ({
  ...jest.requireActual<typeof import('../ssh/session')>('../ssh/session'),
  runScript: jest.fn(async (_target: unknown, script: string) => {
    controller.scripts.push(script);
    const { switchStatusScript: status } = jest.requireActual<typeof import('./device-scripts')>('./device-scripts');
    if (script !== status()) return '';
    return controller.status === 'idle' ? 'idle\n' : `${controller.status} ${await runningToken()}\n`;
  }),
}));

const PRINCIPAL = { userId: 42, source: 'session' } as never;
const DIGEST = 'a'.repeat(64);

describe('updates and connection changes', () => {
  let world: ReturnType<typeof createWorld>;
  let service: WagoChangeService;

  function createWorld() {
    const storage = createWagoTestStorage();
    const brokers = [1, 2].map((id) => ({
      id,
      name: `Broker ${id}`,
      host: `broker${id}.fixture.invalid`,
      port: 1883,
      useTls: false,
    }));
    const provision = jest.fn(async () => ({ username: 'controller', password: 'fixture-password' }));
    const context = {
      storage: storage.storage,
      persistence: storage.persistence,
      logger: { warn: jest.fn() },
      audit: { record: jest.fn(async () => ({ status: 'recorded' })) },
      getMqttServerConfig: jest.fn(async (id: number) => brokers.find((broker) => broker.id === id) ?? null),
      getMqttCredentialProvisioning: () => ({ provision }),
    };
    const wago = {
      getSettings: jest.fn(async () => ({ operationalPrefix: 'attraccess/wago' })),
      retireLogin: jest.fn(async () => undefined),
      retainLatestConfiguration: jest.fn(async () => undefined),
      refreshNetworkConnection: jest.fn(async () => undefined),
      values: { read: jest.fn(() => ({ heartbeatReceivedAt: Date.now() })) },
    };
    const access = {
      latest: jest.fn(async (controllerId: number) =>
        storage.tables.managedAccess.findOne({ where: { controllerId } }),
      ),
      open: jest.fn(async (_row: unknown, host: string): Promise<unknown> => ({ host })),
    };
    const release = {
      digest: DIGEST,
      bytes: 1024,
      image: `ghcr.io/attraccess/wago-cc100-runtime@sha256:${DIGEST}`,
      manifest: { runtimeVersion: '2.0.0', hardware: { profile: CC100_DIGITAL_PROFILE_ID } },
    };
    const artifacts = {
      current: jest.fn(async () => release),
      acquire: jest.fn(async () => ({ ...release, directory: '/nonexistent/wago', path: '/nonexistent/wago/bundle' })),
    };
    return { storage, tables: storage.tables, context, wago, access, artifacts, provision };
  }

  let id: number;

  beforeEach(async () => {
    Object.assign(controller, { status: 'idle', scripts: [] });
    world = createWorld();
    const now = new Date().toISOString();
    ({ id } = await world.tables.controllers.insert({
      hardwareId: 'cc100-door',
      name: 'Door',
      trustState: 'claimed',
      mqttServerId: 1,
      pairingCodeHash: 'fixture',
      protocolVersion: '1.0.0',
      runtimeVersion: '1.0.0',
      capabilities: '[]',
      lastSeenAt: now,
      createdAt: now,
      updatedAt: now,
    } as never));
    const setup = await world.tables.commissioningSessions.insert({
      hardwareId: 'cc100-door',
      mqttServerId: 1,
      targetHost: '10.0.0.7',
      hostKeyFingerprint: 'SHA256:fixture',
      firmwareBaseline: '31',
      state: 'completed',
      initiatingPrincipal: JSON.stringify(PRINCIPAL),
      createdAt: now,
      updatedAt: now,
    } as never);
    await world.tables.managedAccess.insert({
      sessionId: setup.id,
      controllerId: id,
      host: '10.0.0.7',
      fingerprint: 'SHA256:fixture',
      state: 'root-key',
      encryptedCredentials: 'sealed',
    } as never);
    runningToken = async () => {
      const [row] = await world.tables.controllerChanges.find({});
      return JSON.parse(row.metadata).token;
    };
    service = new WagoChangeService(
      world.context as never,
      world.wago as never,
      world.access as never,
      world.artifacts as never,
    );
    service.pollEveryMs = 5;
  });
  afterEach(() => service.onModuleDestroy());

  /** Waits until the operation that runs in the background has recorded its end. */
  async function ended() {
    for (let tries = 0; tries < 1_000; tries++) {
      const management = await service.management(id);
      const [lock] = await world.tables.deviceOperations.find({ where: { owner: { ne: null } } });
      if (!lock && management.software.state !== 'updating' && management.connection.state !== 'changing')
        return management;
      await new Promise((resolve) => setTimeout(resolve, 5));
    }
    throw new Error('The change did not end');
  }

  const change = (body: unknown) => service.changeConnection(id, body, PRINCIPAL);
  const launched = () => controller.scripts.some((script) => script.includes('switch.sh'));

  it('says what runs, what would be installed and that an unknown controller does not exist', async () => {
    await expect(service.management(id)).resolves.toMatchObject({
      access: 'ready',
      address: '10.0.0.7',
      mqttServerId: 1,
      firmware: '31',
      software: { running: '1.0.0', desired: '2.0.0', state: 'unknown', failure: null },
      connection: { state: 'idle', failure: null, leftoverLogins: [] },
    });
    await expect(service.management(id + 1)).rejects.toThrow('controller not found');
    await world.tables.managedAccess.update({ controllerId: id }, { state: 'managed' });
    await expect(service.management(id)).resolves.toMatchObject({ access: 'setup-required' });
    await expect(service.update(id)).rejects.toThrow('Set the controller up again first.');
  });

  it('updates a controller and keeps nothing of a successful update', async () => {
    controller.status = 'done';
    await service.update(id);
    await ended();
    expect(await world.tables.controllerChanges.find({})).toEqual([]);
    expect(world.context.audit.record).toHaveBeenLastCalledWith(
      expect.objectContaining({ action: 'wago.runtime_update', outcome: 'succeeded' }),
    );
  });

  it('says why an update was taken back and does not try that version again by itself', async () => {
    controller.status = 'restored not-reported';
    await service.update(id);
    await expect(ended()).resolves.toMatchObject({
      software: { state: 'failed', to: '2.0.0', failure: { reason: 'not-reported', restored: true } },
    });
    controller.scripts = [];
    await service.scan();
    expect(controller.scripts).toEqual([]);
    controller.status = 'done';
    await service.retry(id);
    await expect(ended()).resolves.toMatchObject({ software: { failure: null } });
  });

  it('records nothing when the controller is away before anything changed', async () => {
    const { runScript } = jest.requireMock('../ssh/session') as { runScript: jest.Mock };
    runScript.mockRejectedValueOnce(new WagoSshError('unreachable'));
    await service.update(id);
    await expect(ended()).resolves.toMatchObject({ software: { failure: null } });
  });

  it.each([
    {},
    { address: '10.0.0.7' },
    { address: 'controller.local', mqttServerId: 1 },
    { address: '8.8.8.8', mqttServerId: 1 },
    { address: '10.0.0.7', mqttServerId: 0 },
    { address: '10.0.0.7', mqttServerId: 2, password: 'secret' },
  ])('refuses the connection %j', async (body) => {
    await expect(change(body)).rejects.toThrow(BadRequestException);
    expect(controller.scripts).toEqual([]);
  });

  it('only records a new address when the MQTT server stays', async () => {
    await expect(change({ address: '10.0.0.8', mqttServerId: 1 })).resolves.toMatchObject({
      address: '10.0.0.8',
      connection: { state: 'idle' },
    });
    expect(controller.scripts).toEqual([]);
    expect(world.provision).not.toHaveBeenCalled();
  });

  it('moves the controller to another MQTT server and gives up the old login', async () => {
    controller.status = 'idle';
    runningToken = async () => {
      const [row] = await world.tables.controllerChanges.find({});
      return JSON.parse(row.metadata).token;
    };
    const { runScript } = jest.requireMock('../ssh/session') as { runScript: jest.Mock };
    const answer = runScript.getMockImplementation() as (...args: unknown[]) => Promise<string>;
    runScript.mockImplementation(async (target: unknown, script: string) => {
      if (script.includes('switch.sh') && script !== switchStatusScript()) controller.status = 'done';
      return answer(target, script);
    });
    await change({ address: '10.0.0.7', mqttServerId: 2 });
    await expect(ended()).resolves.toMatchObject({ mqttServerId: 2, connection: { state: 'idle' } });
    expect(world.wago.retireLogin).toHaveBeenCalledWith(id, 1);
    expect(launched()).toBe(true);
    // The new server gets the controller's version before the controller can subscribe there.
    expect(world.wago.retainLatestConfiguration).toHaveBeenCalledWith(expect.objectContaining({ id }), 2);
    expect(world.wago.retainLatestConfiguration.mock.invocationCallOrder[0]).toBeLessThan(
      world.provision.mock.invocationCallOrder[0],
    );
    runScript.mockImplementation(answer);
  });

  it('refuses a server it cannot publish to, before anything on the controller changes', async () => {
    controller.status = 'idle';
    world.wago.retainLatestConfiguration.mockRejectedValueOnce(new Error('Timeout connecting to MQTT server 2'));
    await expect(change({ address: '10.0.0.7', mqttServerId: 2 })).rejects.toThrow(
      'Attraccess cannot reach this MQTT server.',
    );
    expect(world.provision).not.toHaveBeenCalled();
    expect(launched()).toBe(false);
    await expect(service.management(id)).resolves.toMatchObject({ mqttServerId: 1, connection: { state: 'idle' } });
  });

  it('says which server the controller came back from', async () => {
    const { runScript } = jest.requireMock('../ssh/session') as { runScript: jest.Mock };
    const answer = runScript.getMockImplementation() as (...args: unknown[]) => Promise<string>;
    runScript.mockImplementation(async (target: unknown, script: string) => {
      if (script.includes('switch.sh') && script !== switchStatusScript()) controller.status = 'restored not-reported';
      return answer(target, script);
    });
    await change({ address: '10.0.0.7', mqttServerId: 2 });
    await expect(ended()).resolves.toMatchObject({
      mqttServerId: 1,
      connection: { state: 'failed', failure: { mqttServerName: 'Broker 2', restored: true } },
    });
    expect(world.wago.retireLogin).toHaveBeenCalledWith(id, 2);
    runScript.mockImplementation(answer);
  });

  it('sends the new password along to go back with when both server entries are on one host', async () => {
    const brokers = await Promise.all([1, 2].map((server) => world.context.getMqttServerConfig(server)));
    Object.assign(brokers[1], { host: brokers[0].host, port: 8883 });
    await change({ address: '10.0.0.7', mqttServerId: 2 });
    expect(controller.scripts.some((script) => script.includes('$state/override'))).toBe(true);
  });

  it.each([
    ['host-key-changed', 'The device at this address is not this controller.'],
    ['unreachable', 'The controller cannot be reached at this address.'],
  ] as const)('changes nothing when the address answers %s', async (failure, message) => {
    world.access.open.mockRejectedValueOnce(new WagoSshError(failure));
    await expect(change({ address: '10.0.0.8', mqttServerId: 2 })).rejects.toThrow(message);
    expect(await service.management(id)).toMatchObject({ address: '10.0.0.7', connection: { state: 'idle' } });
    expect(world.provision).not.toHaveBeenCalled();
  });

  it('leaves an update unconfirmed when the controller never says how the switch ended', async () => {
    controller.status = 'running';
    service.followMs = 20;
    await service.update(id);
    await expect(ended()).resolves.toMatchObject({
      software: { state: 'failed', failure: { reason: 'unconfirmed', restored: false } },
    });
  });

  it('says a connection change is unconfirmed when the controller cannot be asked', async () => {
    const { runScript } = jest.requireMock('../ssh/session') as { runScript: jest.Mock };
    const answer = runScript.getMockImplementation() as (...args: unknown[]) => Promise<string>;
    let started = false;
    runScript.mockImplementation(async (target: unknown, script: string) => {
      if (started && script === switchStatusScript()) throw new WagoSshError('unreachable');
      started ||= script.includes('switch.sh') && script !== switchStatusScript();
      return answer(target, script);
    });
    service.followMs = 20;
    await change({ address: '10.0.0.7', mqttServerId: 2 });
    await expect(ended()).resolves.toMatchObject({
      connection: { state: 'failed', failure: { restored: false } },
    });
    runScript.mockImplementation(answer);
  });

  it('refuses a change while the controller is being set up', async () => {
    await world.tables.commissioningSessions.update({ hardwareId: 'cc100-door' }, { state: 'running' });
    await expect(change({ address: '10.0.0.8', mqttServerId: 1 })).rejects.toThrow('being set up');
  });
});
