import { WagoAccessService } from '../access/access';
import { bootSetup, settled, startSetup, until } from './run.test-utils';
import type { WagoSetupService } from './service';
import {
  ADDRESS,
  FINGERPRINT,
  OPERATOR,
  controller,
  resetController,
  setupWorld,
  type SetupWorld,
} from './setup.test-utils';

jest.mock('../ssh/session', () => jest.requireActual('./setup.test-utils').sessionMock());
jest.mock('../ssh/host-identity', () => jest.requireActual('./setup.test-utils').hostIdentityMock());
jest.mock('./recognise', () => jest.requireActual('./setup.test-utils').recogniseMock());
jest.mock('./sleep', () => jest.requireActual('./setup.test-utils').sleepMock());

const LOCK = `setup:${ADDRESS}`;
/** WAGO's public Ed25519 host key, which every new controller with firmware 31 shows. */
const PLACEHOLDER = 'SHA256:K1WQBPX6U6ANQnylvrza5bAXetM7KtYn6qj/x0PvZhM';
const OTHER_FINGERPRINT = `SHA256:${'C'.repeat(43)}`;

describe('stopping, retrying and continuing a setup', () => {
  let world: SetupWorld;
  let services: WagoSetupService[];
  let service: WagoSetupService;

  const boot = () => {
    const booted = bootSetup(world);
    services.push(booted);
    return booted;
  };
  beforeEach(() => {
    resetController();
    world = setupWorld();
    services = [];
    service = boot();
  });
  afterEach(() => services.forEach((booted) => booted.onModuleDestroy()));

  const row = (id: number) => world.tables.commissioningSessions.get(id);
  const ended = (id: number) => settled(world, service, id);
  const start = () => startSetup(service);

  /** A setup that waits for the live values of a controller it has already registered. */
  async function connecting() {
    controller.live = false;
    const id = await start();
    await until(() => world.wago.values.reportedSince.mock.calls.length > 0, 'The wait for live values');
    return id;
  }

  /** A setup that failed while the controller was being prepared. */
  async function failedInPreparation() {
    controller.failOn = { contains: 'runtime-version=0', output: 'WAGO_SETUP_FAIL=docker-start-timeout', exitCode: 1 };
    const id = await start();
    expect((await ended(id)).state).toBe('failed');
    return id;
  }

  /** A registered controller with its own access, as an earlier setup left it. */
  async function registered(over: { state?: string; host?: string; fingerprint?: string; trustState?: string } = {}) {
    const now = new Date().toISOString();
    const { id } = await world.tables.controllers.insert({
      hardwareId: 'cc100-registered',
      name: 'Old door',
      trustState: over.trustState ?? 'claimed',
      mqttServerId: 1,
      pairingCodeHash: 'fixture',
      protocolVersion: '1.0.0',
      runtimeVersion: '1.0.0',
      capabilities: '[]',
      lastSeenAt: now,
      createdAt: now,
      updatedAt: now,
    } as never);
    await world.tables.managedAccess.insert({
      sessionId: 900,
      controllerId: id,
      host: over.host ?? ADDRESS,
      fingerprint: over.fingerprint ?? FINGERPRINT,
      state: over.state ?? 'root-key',
      encryptedCredentials: world.context.secrets.encrypt(
        JSON.stringify({ privateKey: 'gone', rootPassword: controller.recovery, hardwareId: 'cc100-registered' }),
      ),
    } as never);
    return id;
  }

  it('takes back what a stopped setup installed and leaves the factory login', async () => {
    const id = await connecting();
    expect(controller.keyInstalled).toBe(true);
    await service.stop(id, OPERATOR);
    expect(await ended(id)).toMatchObject({ state: 'stopped', leftovers: false });
    expect(world.wago.revokeEnrollmentById).toHaveBeenCalled();
    expect(world.wago.remove).toHaveBeenCalled();
    expect(await world.tables.managedAccess.find({})).toEqual([]);
    expect(controller).toMatchObject({ keyInstalled: false, rootPasswords: ['wago'] });
    expect(await service.list()).toEqual([]);

    // The next setup of this address must not claim that it already erased something.
    controller.live = true;
    const again = await start();
    expect(again).not.toBe(id);
    expect((await ended(again)).state).toBe('done');
  });

  it('keeps the entry of a controller it took over, but no longer as set up', async () => {
    const controllerId = await registered({ state: 'retired' });
    const id = await connecting();
    await service.stop(id, OPERATOR);
    await ended(id);
    expect(world.wago.remove).not.toHaveBeenCalled();
    expect(await world.tables.controllers.get(controllerId)).toMatchObject({ trustState: 'untrusted' });
  });

  it('says that something may be left when a stop cannot reach the controller, and cleans it next time', async () => {
    const id = await connecting();
    controller.unreachable = true;
    await service.stop(id, OPERATOR);
    expect(await ended(id)).toMatchObject({ state: 'stopped', erased: true, leftovers: true });
    Object.assign(controller, { unreachable: false, live: true });
    // Password login is the one Attraccess set; only its own temporary key and stored access get in.
    const again = await start();
    expect(again).toBe(id);
    expect(await ended(again)).toMatchObject({ state: 'done', leftovers: false });
  });

  it('does not interrupt a stop that is already running', async () => {
    const id = await connecting();
    await service.stop(id, OPERATOR);
    const requested = (await row(id))?.stopRequestedAt;
    expect((await service.stop(id, OPERATOR)).id).toBe(id);
    expect([requested, null]).toContain((await row(id))?.stopRequestedAt ?? null);
    expect(await ended(id)).toMatchObject({ state: 'stopped', leftovers: false });
  });

  it('does not lose a stop that arrives while the controller is checked again', async () => {
    const id = await failedInPreparation();
    const scan = jest.mocked(jest.requireMock('../ssh/host-identity').scanHostKey as () => Promise<unknown>);
    scan.mockImplementationOnce(async () => {
      await service.stop(id, OPERATOR);
      return { fingerprint: FINGERPRINT, label: 'ED25519' };
    });
    await expect(service.retry(id, OPERATOR)).resolves.toMatchObject({
      ok: false,
      failure: { code: 'controller-busy' },
    });
    expect((await ended(id)).state).toBe('stopped');
    expect(world.harden).not.toHaveBeenCalled();
  });

  it('lets only one of two instances run a setup, and the other take it over after a crash', async () => {
    const id = await connecting();
    const second = boot();
    const calls = world.wago.createEnrollment.mock.calls.length;
    await new Promise((resolve) => setTimeout(resolve, 200));
    expect(world.wago.createEnrollment.mock.calls.length).toBe(calls);
    // The first instance dies without a word: its lease runs out.
    service['runner']['active'].get(id)?.abort();
    service.onModuleDestroy();
    controller.live = true;
    await world.tables.deviceOperations.update({ leaseUntil: { isNull: false } }, { leaseUntil: new Date(0) });
    await second['runner'].resume();
    expect(await settled(world, second, id)).toMatchObject({ state: 'done' });
  });

  it('stops a setup another instance runs', async () => {
    const id = await connecting();
    await boot().stop(id, OPERATOR);
    expect(await ended(id)).toMatchObject({ state: 'stopped', leftovers: false });
  }, 30_000);

  /** The setup fails after it has secured the controller. */
  async function failedAfterSecuring() {
    const harden = WagoAccessService.prototype.harden.bind(world.access);
    world.harden.mockImplementationOnce(async (...args) => {
      await harden(...args);
      throw new Error('the connection was lost');
    });
    const id = await start();
    expect((await ended(id)).state).toBe('failed');
    return id;
  }

  it('only waits for the live values when the secured controller runs', async () => {
    const id = await failedAfterSecuring();
    controller.scripts = [];
    await expect(service.retry(id, OPERATOR)).resolves.toMatchObject({ ok: true });
    expect((await ended(id)).state).toBe('done');
    expect(controller.scripts).toEqual([]);
    expect(world.harden).toHaveBeenCalledTimes(1);
  });

  it('sets a secured controller up from the start when it no longer runs', async () => {
    const id = await failedAfterSecuring();
    controller.live = false;
    const claim = world.wago.claim.getMockImplementation() as (...args: unknown[]) => Promise<void>;
    world.wago.claim.mockImplementationOnce(async (...args: unknown[]) => {
      controller.live = true;
      await claim(...args);
    });
    await expect(service.retry(id, OPERATOR)).resolves.toMatchObject({ ok: true });
    expect((await ended(id)).state).toBe('done');
    expect(world.harden).toHaveBeenCalledTimes(2);
  });

  it('gives up the old MQTT login of a controller it takes over before it issues a new one', async () => {
    const controllerId = await registered({ state: 'retired' });
    expect((await ended(await start())).state).toBe('done');
    const { releaseRegistration, createEnrollment, claim } = world.wago;
    expect(releaseRegistration).toHaveBeenCalledWith(controllerId, expect.any(Function));
    const [released, issued, claimed] = [releaseRegistration, createEnrollment, claim].map(
      (mock) => (mock as jest.Mock).mock.invocationCallOrder[0],
    );
    expect(released).toBeLessThan(issued);
    expect(issued).toBeLessThan(claimed);
    expect(await world.tables.managedAccess.get(900)).toBeNull();
  });

  it.each([
    ['at its address', {}],
    ['with access that needs recovery', { state: 'hardening' }],
    ['that got a new address', { host: '10.99.0.200' }],
  ])('refuses a registered controller %s before it changes anything', async (_case, over) => {
    await registered(over);
    await expect(service.check({ address: ADDRESS })).resolves.toMatchObject({
      ok: false,
      failure: { code: 'already-set-up' },
    });
    await expect(service.start({ address: ADDRESS, name: 'Again' }, OPERATOR)).resolves.toMatchObject({
      ok: false,
      failure: { code: 'already-set-up' },
    });
    await expect(service.blink({ address: ADDRESS })).resolves.toEqual({ blinked: false });
    expect(controller.scripts).toEqual([]);
  });

  it('refuses a registered controller also where an earlier setup of another one failed', async () => {
    await failedInPreparation();
    controller.fingerprint = OTHER_FINGERPRINT;
    controller.scripts = [];
    await registered({ fingerprint: OTHER_FINGERPRINT });
    await expect(service.start({ address: ADDRESS, name: 'Again' }, OPERATOR)).resolves.toMatchObject({
      ok: false,
      failure: { code: 'already-set-up' },
    });
    expect(controller.scripts).toEqual([]);
  });

  it('never tries a failed setup again on another controller', async () => {
    const id = await failedInPreparation();
    Object.assign(controller, {
      fingerprint: OTHER_FINGERPRINT,
      keyInstalled: false,
      rootPasswords: ['wago'],
      scripts: [],
    });
    await expect(service.retry(id, OPERATOR)).resolves.toMatchObject({
      ok: false,
      failure: { code: 'controller-changed' },
    });
    expect(controller.scripts).toEqual([]);
    expect(await service.get(id)).toMatchObject({ state: 'failed', failure: { code: 'controller-changed' } });

    // Chosen again on purpose, it gets a setup of its own.
    const other = await start();
    expect(other).not.toBe(id);
    expect(await ended(other)).toMatchObject({ state: 'done' });
    expect((await row(other))?.hardwareId).not.toBe((await row(id))?.hardwareId);
    expect((await service.get(id)).state).toBe('stopped');
  });

  it('tries a setup with a public host key again only on the controller that knows its temporary key', async () => {
    controller.fingerprint = PLACEHOLDER;
    const id = await failedInPreparation();
    Object.assign(controller, { keyInstalled: false, scripts: [] });
    await expect(service.retry(id, OPERATOR)).resolves.toMatchObject({ failure: { code: 'controller-changed' } });
    expect(controller.scripts).toEqual([]);
    expect(controller.passwordsSeen.filter((password) => password !== 'wago')).toEqual([]);
  });

  it('does not take the entry of a newer setup with it', async () => {
    const id = await connecting();
    const { hardwareId } = (await row(id)) ?? {};
    await world.tables.commissioningSessions.insert({
      ...(await row(id)),
      id: undefined,
      hardwareId,
      targetHost: '10.99.0.8',
      state: 'completed',
    } as never);
    await service.stop(id, OPERATOR);
    await ended(id);
    expect(world.wago.remove).not.toHaveBeenCalled();
    expect(world.wago.releaseRegistration).not.toHaveBeenCalled();
  });

  it('goes on when the enrollment of a former MQTT server cannot be revoked', async () => {
    world.harden.mockRejectedValueOnce(new Error('not verified'));
    const id = await start();
    expect((await ended(id)).state).toBe('failed');
    world.wago.revokeEnrollmentById.mockRejectedValue(new Error('MQTT server not found'));
    await expect(service.retry(id, OPERATOR)).resolves.toMatchObject({ ok: true });
    expect((await ended(id)).state).toBe('done');
  });

  it('waits for a controller that is just restarting before it gives up cleaning it', async () => {
    const id = await connecting();
    controller.unreachable = true;
    await service.stop(id, OPERATOR);
    setTimeout(() => void (controller.unreachable = false), 50);
    expect(await ended(id)).toMatchObject({ state: 'stopped', leftovers: false });
  });

  it('leaves stored access of a controller that had this address before alone', async () => {
    const kept = controller.recovery;
    await registered({ state: 'retired', fingerprint: OTHER_FINGERPRINT });
    expect((await ended(await start())).state).toBe('done');
    expect(await world.tables.managedAccess.get(900)).not.toBeNull();
    expect(controller.passwordsSeen).not.toContain(kept);
  });

  it('completes although older records of the controller cannot be deleted', async () => {
    const remove = jest.spyOn(service['storage'].commissioningSessions, 'delete').mockRejectedValue(new Error('down'));
    expect((await ended(await start())).state).toBe('done');
    remove.mockRestore();
  });

  it('records who registered the controller', async () => {
    await ended(await start());
    for (const outcome of ['attempted', 'succeeded'])
      expect(world.context.audit.record).toHaveBeenCalledWith(
        expect.objectContaining({
          action: 'wago.claim',
          outcome,
          principal: expect.objectContaining({ userId: 42 }),
          subject: { type: 'wago.controller', id: expect.any(Number) },
        }),
      );
  });
});
