import { BadRequestException } from '@nestjs/common';
import { CC100_DIGITAL_PROFILE_ID } from '../../shared/hardware-profile';
import { ControllerCommandError } from '../ssh/session';
import { WagoSshError } from '../ssh/ssh-errors';
import { createWagoTestStorage } from '../storage/testing';
import { switchStatusScript } from './device-scripts';
import { WagoChangeService } from './service';

/**
 * The fixture controller: `status` is how its switch ended, `token` names the switch (unset: the change on record), and
 * `fails` makes the step that matches it fail.
 */
const controller = {
  status: 'idle',
  token: undefined as string | undefined,
  steps: [] as string[],
  scripts: [] as string[],
  fails: undefined as { step: string; error: Error; times?: number } | undefined,
};
let recordedToken: () => Promise<string>;

/** The steps of a change, told apart by what only that script does. */
function stepOf(script: string, file: string | undefined): string {
  if (file) return 'stage';
  if (script === switchStatusScript()) return 'status';
  if (script.includes('switch.sh" run')) return 'launch';
  return script.includes('> "$state/token"') ? 'prepare' : 'unknown';
}

jest.mock('../ssh/session', () => ({
  ...jest.requireActual<typeof import('../ssh/session')>('../ssh/session'),
  runScript: jest.fn(async (_target: unknown, script: string, { file }: { file?: string }) => {
    const step = stepOf(script, file);
    controller.steps.push(step);
    controller.scripts.push(script);
    if (controller.fails?.step === step && (controller.fails.times ??= Infinity) > 0) {
      controller.fails.times--;
      throw controller.fails.error;
    }
    if (step !== 'status') return '';
    return controller.status === 'idle'
      ? 'idle\n'
      : `${controller.status} ${controller.token ?? (await recordedToken())}\n`;
  }),
}));

const PRINCIPAL = { userId: 42, source: 'session' } as never;
const DIGEST = 'a'.repeat(64);
const TOKEN = 'c'.repeat(32);
const LOST = new WagoSshError('connection-lost');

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
      rememberLogin: jest.fn(async () => undefined),
      keepLogin: jest.fn(async () => undefined),
      retireLogin: jest.fn(async () => undefined),
      refreshSubscriptionsAfter: jest.fn(async () => undefined),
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
    Object.assign(controller, { status: 'idle', token: undefined, steps: [], scripts: [], fails: undefined });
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
    recordedToken = async () => {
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
  const toServer2 = { address: '10.0.0.7', mqttServerId: 2 };
  const outcomes = () =>
    (world.context.audit.record.mock.calls as unknown as [{ action: string; outcome: string }][]).map(
      ([{ action, outcome }]) => `${action} ${outcome}`,
    );
  /** A change left behind by a server that stopped, or that could not be seen to its end. */
  async function leftBehind(kind: 'update' | 'connection', state: 'running' | 'failed', value: object, ageMs = 0) {
    const metadata = JSON.stringify({ token: TOKEN, principal: PRINCIPAL, ...value });
    const updatedAt = new Date(Date.now() - ageMs).toISOString();
    await world.tables.controllerChanges.insert({ controllerId: id, kind, state, metadata, updatedAt } as never);
  }
  const moving = { mqttServerId: 2, previousMqttServerId: 1, renewed: false };
  const offline = () => world.wago.values.read.mockReturnValue({ heartbeatReceivedAt: 0 });
  /** Nothing of a scan goes on in the background. */
  async function scanned() {
    await service.scan();
    return ended();
  }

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

  describe('updates', () => {
    it('start by themselves, step by step, and leave nothing behind when they succeed', async () => {
      controller.status = 'done';
      await expect(scanned()).resolves.toMatchObject({
        software: { running: '2.0.0', state: 'current', failure: null },
      });
      // It is not due again before the controller's next report.
      await scanned();
      expect(controller.steps).toEqual(['prepare', 'stage', 'launch', 'status']);
      expect(await world.tables.controllerChanges.find({})).toEqual([]);
      expect(outcomes()).toEqual(['wago.runtime_update attempted', 'wago.runtime_update succeeded']);
    });

    it.each([
      ['is offline', () => offline()],
      ['already runs the version', () => world.tables.controllers.update({ id }, { runtimeVersion: '2.0.0' })],
      ['was set up before', () => world.tables.managedAccess.update({ controllerId: id }, { state: 'managed' })],
    ])('do not start while the controller %s', async (_case, arrange) => {
      await arrange();
      await scanned();
      expect(controller.steps).toEqual([]);
    });

    it('run for two controllers at a time', async () => {
      const [first] = await world.tables.controllers.find({});
      const [access] = await world.tables.managedAccess.find({});
      const [setup] = await world.tables.commissioningSessions.find({});
      for (const n of [2, 3]) {
        const row = { ...first, hardwareId: `cc100-${n}` } as Partial<typeof first>;
        delete row.id;
        const session = { ...setup, hardwareId: `cc100-${n}`, targetHost: `10.0.1.${n}` } as Partial<typeof setup>;
        delete session.id;
        const { id: sessionId } = await world.tables.commissioningSessions.insert(session as never);
        const { id: controllerId } = await world.tables.controllers.insert(row as never);
        const host = `10.0.1.${n}`;
        await world.tables.managedAccess.insert({ ...access, sessionId, controllerId, host, fingerprint: host });
      }
      controller.status = 'running';
      await service.scan();
      expect(await world.tables.controllerChanges.find({ where: { state: 'running' } })).toHaveLength(2);
    });

    it('say why they were taken back and do not try that version again by themselves', async () => {
      controller.status = 'restored not-reported';
      await service.update(id);
      await expect(ended()).resolves.toMatchObject({
        software: { state: 'failed', to: '2.0.0', failure: { reason: 'not-reported', restored: true } },
      });
      expect(outcomes()).toEqual(['wago.runtime_update attempted', 'wago.runtime_update failed']);
      controller.steps = [];
      await scanned();
      expect(controller.steps).toEqual([]);
      controller.status = 'done';
      const other = { userId: 7, source: 'session' } as never;
      await service.retry(id, other);
      await expect(ended()).resolves.toMatchObject({ software: { failure: null } });
      expect(world.context.audit.record).toHaveBeenLastCalledWith(
        expect.objectContaining({ outcome: 'succeeded', principal: other }),
      );
    });

    it('never say that the old version runs when it could not be put back, or when the controller is silent', async () => {
      controller.status = 'restore-failed start-failed';
      await service.update(id);
      await expect(ended()).resolves.toMatchObject({
        software: { failure: { reason: 'start-failed', restored: false } },
      });
      // It tries again, although nobody hears it.
      offline();
      controller.status = 'running';
      await service.scan();
      await expect(service.management(id)).resolves.toMatchObject({
        software: { state: 'failed', failure: { reason: 'start-failed', restored: false } },
      });
      world.wago.values.read.mockReturnValue({ heartbeatReceivedAt: Date.now() });
      controller.status = 'restored start-failed';
      await expect(scanned()).resolves.toMatchObject({ software: { failure: { restored: true } } });
      offline();
      await expect(service.management(id)).resolves.toMatchObject({ software: { failure: { restored: false } } });
    });

    it('keep the failure on record while "Try again" cannot start', async () => {
      controller.status = 'restored not-reported';
      await service.update(id);
      await ended();
      let during: unknown;
      world.access.open.mockImplementationOnce(async () => {
        during = (await service.management(id)).software.failure;
        throw new WagoSshError('unreachable');
      });
      await expect(service.retry(id, PRINCIPAL)).rejects.toThrow('The controller cannot be reached at this address.');
      expect(during).toMatchObject({ reason: 'not-reported' });
      await expect(service.management(id)).resolves.toMatchObject({
        software: { failure: { reason: 'not-reported' } },
      });
    });

    it('show what the controller said when it could not be prepared', async () => {
      controller.fails = { step: 'stage', error: new ControllerCommandError(1, 'Insufficient runtime storage') };
      await service.update(id);
      await expect(ended()).resolves.toMatchObject({
        software: { failure: { reason: 'prepare', restored: true, details: 'Insufficient runtime storage' } },
      });
      expect(controller.steps).toEqual(['prepare', 'stage']);
    });

    it('are unconfirmed when the controller never says how the switch ended', async () => {
      controller.status = 'running';
      service.followMs = 20;
      await service.update(id);
      await expect(ended()).resolves.toMatchObject({
        software: { state: 'failed', failure: { reason: 'unconfirmed', restored: false } },
      });
    });

    it('never start without a record in the audit log', async () => {
      world.context.audit.record.mockResolvedValue({ status: 'failed' });
      await expect(service.update(id)).rejects.toThrow('The audit log is unavailable. Try again later.');
      expect(controller.steps).toEqual([]);
    });

    describe('that cannot start', () => {
      beforeEach(() => jest.useFakeTimers({ doNotFake: ['setTimeout', 'setImmediate', 'nextTick', 'setInterval'] }));
      afterEach(() => jest.useRealTimers());

      it.each([
        ['the connection is lost during the upload', () => void (controller.fails = { step: 'stage', error: LOST })],
        ['the login fails', () => void world.access.open.mockRejectedValue(LOST)],
        ['the stored access is refused', () => void world.access.open.mockResolvedValue(null)],
      ])('are tried again with growing pauses and then shown as failed when %s', async (_case, arrange) => {
        arrange();
        let tries = 0;
        world.access.open.mockClear();
        for (let minute = 0; minute < 120; minute += 0.5) {
          const { software } = await scanned();
          if (software.failure) break;
          jest.setSystemTime(Date.now() + 30_000);
        }
        tries = world.access.open.mock.calls.length;
        expect(tries).toBe(8);
        await expect(service.management(id)).resolves.toMatchObject({
          software: { state: 'failed', failure: { reason: 'prepare', details: expect.any(String) } },
        });
        // Every recorded attempt has an outcome.
        expect(outcomes().filter((one) => one.endsWith('attempted')).length).toBe(
          outcomes().filter((one) => one.endsWith('failed')).length,
        );
      });
    });
  });

  describe('a change that Attraccess did not see to its end', () => {
    it('is followed again after a restart', async () => {
      await leftBehind('update', 'running', { from: '1.0.0', to: '2.0.0' });
      controller.status = 'running';
      await service.scan();
      await expect(service.management(id)).resolves.toMatchObject({ software: { state: 'updating' } });
      controller.status = 'restored start-failed';
      await expect(ended()).resolves.toMatchObject({ software: { failure: { reason: 'start-failed' } } });
      expect(controller.steps.every((step) => step === 'status')).toBe(true);
    });

    it('is forgotten when the switch was never launched, so that the update starts again', async () => {
      await leftBehind('update', 'running', { from: '1.0.0', to: '2.0.0' });
      controller.status = 'restored not-launched';
      await scanned();
      expect(await world.tables.controllerChanges.find({})).toEqual([]);
    });

    it('is not taken for another one on the controller', async () => {
      await leftBehind('connection', 'running', moving);
      Object.assign(controller, { status: 'done', token: 'f'.repeat(32) });
      await expect(scanned()).resolves.toMatchObject({ mqttServerId: 1, connection: { state: 'failed' } });
    });

    it('ends as unconfirmed when the controller stays away', async () => {
      await leftBehind('update', 'running', { from: '1.0.0', to: '2.0.0' }, 13 * 60_000);
      world.access.open.mockRejectedValue(LOST);
      await expect(scanned()).resolves.toMatchObject({
        software: { failure: { reason: 'unconfirmed', restored: false } },
      });
      // A new address is accepted then.
      world.access.open.mockImplementation(async (_row: unknown, host: string) => ({ host }));
      controller.status = 'restored interrupted';
      await expect(change({ address: '10.0.0.8', mqttServerId: 1 })).resolves.toMatchObject({ address: '10.0.0.8' });
    });

    it('is found out although the controller now reports to the new server, where nobody listens', async () => {
      await leftBehind('connection', 'failed', { ...moving, unconfirmed: true });
      offline();
      controller.status = 'done';
      await expect(scanned()).resolves.toMatchObject({ mqttServerId: 2, connection: { state: 'idle' } });
      expect(world.wago.keepLogin).toHaveBeenCalledWith(id, 2);
      expect(world.wago.retireLogin).toHaveBeenCalledWith(id, 1);
    });

    it('is settled before a new address is saved, and "the same server" then is the one it moved to', async () => {
      await leftBehind('connection', 'failed', { ...moving, unconfirmed: true });
      controller.status = 'done';
      await expect(change({ address: '10.0.0.8', mqttServerId: 1 })).resolves.toMatchObject({
        address: '10.0.0.8',
        mqttServerId: 2,
        connection: { state: 'idle' },
      });
      expect(controller.steps).toEqual(['status']);
    });

    it('keeps another change from starting while it runs', async () => {
      await leftBehind('connection', 'failed', { ...moving, unconfirmed: true });
      controller.status = 'running';
      await expect(service.update(id)).rejects.toThrow('Another operation is running');
      await expect(change(toServer2)).rejects.toThrow('Another operation is running');
      expect(controller.steps).toEqual(['status', 'status']);
    });
  });

  describe('connection changes', () => {
    it.each([
      {},
      { address: '10.0.0.7' },
      { address: 'controller.local', mqttServerId: 1 },
      { address: '8.8.8.8', mqttServerId: 1 },
      { address: '10.0.0.7', mqttServerId: 0 },
      { address: '10.0.0.7', mqttServerId: 2, password: 'secret' },
    ])('refuse %j', async (body) => {
      await expect(change(body)).rejects.toThrow(BadRequestException);
      expect(controller.steps).toEqual([]);
    });

    it('only record a new address when the MQTT server stays', async () => {
      await expect(change({ address: '10.0.0.8', mqttServerId: 1 })).resolves.toMatchObject({
        address: '10.0.0.8',
        connection: { state: 'idle' },
      });
      expect(controller.steps).toEqual([]);
      expect(world.provision).not.toHaveBeenCalled();
      expect(outcomes()).toEqual(['wago.network_change attempted', 'wago.network_change succeeded']);
    });

    it('move the controller to another MQTT server and give up the old login', async () => {
      controller.status = 'done';
      await change(toServer2);
      await expect(ended()).resolves.toMatchObject({ mqttServerId: 2, connection: { state: 'idle' } });
      expect(controller.steps).toEqual(['prepare', 'launch', 'status']);
      expect(world.wago.retireLogin).toHaveBeenCalledTimes(1);
      expect(world.wago.retireLogin).toHaveBeenCalledWith(id, 1);
      expect(world.wago.keepLogin).toHaveBeenCalledWith(id, 2);
      expect(outcomes()).toEqual(['wago.network_change attempted', 'wago.network_change succeeded']);
      // The new server gets the controller's version before the controller can subscribe there, and once more for a
      // version applied meanwhile.
      const retained = world.wago.retainLatestConfiguration.mock;
      expect(retained.calls).toEqual([
        [expect.objectContaining({ id }), 2],
        [expect.objectContaining({ id, mqttServerId: 2 }), 2],
      ]);
      expect(retained.invocationCallOrder[0]).toBeLessThan(world.provision.mock.invocationCallOrder[0]);
      // The login is on record before it exists.
      expect(world.wago.rememberLogin.mock.invocationCallOrder[0]).toBeLessThan(
        world.provision.mock.invocationCallOrder[0],
      );
    });

    it('let the subscriptions be tried again when the new server does not answer at once', async () => {
      controller.status = 'done';
      world.wago.refreshNetworkConnection.mockRejectedValueOnce(new Error('offline'));
      await change(toServer2);
      await ended();
      expect(world.wago.refreshSubscriptionsAfter).toHaveBeenCalledWith('a connection change');
    });

    it('refuse a server they cannot publish to, before anything on the controller changes', async () => {
      world.wago.retainLatestConfiguration.mockRejectedValueOnce(new Error('Timeout connecting to MQTT server 2'));
      await expect(change(toServer2)).rejects.toThrow('Attraccess cannot reach this MQTT server.');
      expect(world.provision).not.toHaveBeenCalled();
      expect(controller.steps).toEqual([]);
      await expect(service.management(id)).resolves.toMatchObject({ mqttServerId: 1, connection: { state: 'idle' } });
    });

    it('leave nothing behind when the server creates no login', async () => {
      world.provision.mockRejectedValueOnce(new Error('refused'));
      await expect(change(toServer2)).rejects.toThrow('The MQTT server could not create a login for the controller.');
      await expect(service.management(id)).resolves.toMatchObject({ connection: { state: 'idle' } });
      expect(world.wago.retireLogin).toHaveBeenCalledWith(id, 2);
      expect(controller.steps).toEqual(['prepare']);
      expect(outcomes()).toEqual(['wago.network_change attempted', 'wago.network_change failed']);
    });

    it('say that the controller is not ready when it refuses the preparation', async () => {
      controller.fails = { step: 'prepare', error: new ControllerCommandError(1, 'still going back') };
      await expect(change(toServer2)).rejects.toThrow('The controller is not ready for this change.');
      expect(world.provision).not.toHaveBeenCalled();
    });

    it.each(['not-reported', 'start-failed'])('say which server the controller came back from (%s)', async (reason) => {
      controller.status = `restored ${reason}`;
      await change(toServer2);
      await expect(ended()).resolves.toMatchObject({
        mqttServerId: 1,
        connection: { state: 'failed', failure: { mqttServerName: 'Broker 2', restored: true, reason } },
      });
      expect(world.wago.retireLogin).toHaveBeenCalledTimes(1);
      expect(world.wago.retireLogin).toHaveBeenCalledWith(id, 2);
    });

    it('send the new password along to go back with only when the old one stops working', async () => {
      controller.status = 'done';
      const sent = () => controller.scripts.some((script) => script.includes('> "$state/override"'));
      await change(toServer2);
      await ended();
      expect(sent()).toBe(false);
      const brokers = await Promise.all([1, 2].map((server) => world.context.getMqttServerConfig(server)));
      Object.assign(brokers[0] as object, { host: brokers[1]?.host, port: 8883 });
      await change({ address: '10.0.0.7', mqttServerId: 1 });
      await ended();
      expect(sent()).toBe(true);
    });

    it('do not claim the old connection when a renewed password never reached the controller', async () => {
      await world.tables.controllers.update({ id }, { runtimeVersion: '2.0.0' });
      controller.status = 'restored not-launched';
      await change({ address: '10.0.0.7', mqttServerId: 1 });
      await expect(ended()).resolves.toMatchObject({ connection: { failure: { restored: false } } });
      // That is the last word: the controller is not asked over and over.
      controller.steps = [];
      await scanned();
      expect(controller.steps).toEqual([]);
      // Saving another address must not hide it, but give the controller a password that works.
      controller.status = 'done';
      await change({ address: '10.0.0.8', mqttServerId: 1 });
      await expect(ended()).resolves.toMatchObject({
        address: '10.0.0.8',
        connection: { state: 'idle', failure: null },
      });
      expect(controller.steps).toEqual(['prepare', 'launch', 'status']);
    });

    it.each([
      ['host-key-changed', 'The device at this address is not this controller.'],
      ['unreachable', 'The controller cannot be reached at this address.'],
    ] as const)('change nothing when the address answers %s', async (failure, message) => {
      world.access.open.mockRejectedValueOnce(new WagoSshError(failure));
      await expect(change({ address: '10.0.0.8', mqttServerId: 2 })).rejects.toThrow(message);
      expect(await service.management(id)).toMatchObject({ address: '10.0.0.7', connection: { state: 'idle' } });
      expect(world.provision).not.toHaveBeenCalled();
    });

    it('keep the login on the new server, unnamed, while nobody knows whether the controller uses it', async () => {
      controller.fails = { step: 'status', error: LOST };
      service.followMs = 20;
      world.wago.rememberLogin.mockImplementation((async (controllerId: number, mqttServerId: number) => {
        await world.tables.mqttCredentialRetirements.insert({ controllerId, mqttServerId });
      }) as never);
      await change(toServer2);
      await expect(ended()).resolves.toMatchObject({
        connection: { state: 'failed', failure: { reason: 'unconfirmed', restored: false }, leftoverLogins: [] },
      });
      expect(world.wago.retireLogin).not.toHaveBeenCalled();
      // "Set up again" drops the record of the change: the login is named then.
      await world.tables.controllerChanges.delete({ controllerId: id });
      await expect(service.management(id)).resolves.toMatchObject({
        connection: { leftoverLogins: [{ server: 'Broker 2', username: 'wago-controller-cc100-door' }] },
      });
    });

    it('wait for a setup and for any other operation on the controller', async () => {
      await world.tables.deviceOperations.insert({
        fingerprint: 'SHA256:fixture',
        owner: 'another instance',
        leaseUntil: new Date(Date.now() + 60_000),
      } as never);
      await expect(change(toServer2)).rejects.toThrow('Another operation is running');
      await expect(service.update(id)).rejects.toThrow('Another operation is running');
      await world.tables.commissioningSessions.update({ hardwareId: 'cc100-door' }, { state: 'running' });
      await expect(change(toServer2)).rejects.toThrow('being set up');
      expect(controller.steps).toEqual([]);
    });
  });
});
