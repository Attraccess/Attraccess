import { fw31IdentityOutput } from '../fixtures/fw31-identity';
import { WagoSetupService } from './service';
import { ADDRESS, OPERATOR, controller, resetController, setupWorld, type SetupWorld } from './setup.test-utils';

jest.mock('../ssh/session', () => jest.requireActual('./setup.test-utils').sessionMock());
jest.mock('../ssh/host-identity', () => jest.requireActual('./setup.test-utils').hostIdentityMock());
jest.mock('./recognise', () => jest.requireActual('./setup.test-utils').recogniseMock());

const PASSWORD = 'the persons own password';

describe('setting up a controller', () => {
  let world: SetupWorld;
  let service: WagoSetupService;

  const boot = () => {
    const booted = new WagoSetupService(
      world.context as never,
      world.wago as never,
      world.managed as never,
      world.artifacts as never,
    );
    booted.onApplicationBootstrap();
    return booted;
  };
  beforeEach(() => {
    resetController();
    world = setupWorld();
    service = boot();
  });
  afterEach(() => service.onModuleDestroy());

  async function settled(id: number) {
    for (let tries = 0; tries < 2_000; tries++) {
      const setup = await service.get(id);
      if (setup.state !== 'running') {
        // The notification and audit entry follow the stored state.
        await new Promise((resolve) => setTimeout(resolve, 100));
        return service.get(id);
      }
      await new Promise((resolve) => setTimeout(resolve, 20));
    }
    throw new Error('The setup did not finish');
  }

  async function start(password?: string) {
    const started = await service.start({ address: ADDRESS, name: 'Pool house', password }, OPERATOR);
    if (started.ok === false) throw new Error(started.failure.code);
    return started.setup.id;
  }

  /** Nothing a person or a log can see, and nothing stored in the clear, holds a secret. */
  async function assertNoSecrets(...also: unknown[]) {
    const seen = JSON.stringify([
      world.output,
      also,
      await service.list(),
      await world.tables.commissioningSessions.find({}),
    ]);
    for (const secret of [PASSWORD, world.credentials.password, world.credentials.claimSecret, 'PRIVATE KEY'])
      expect(seen).not.toContain(secret);
  }

  it('checks the controller without changing it', async () => {
    await expect(service.check({ address: ADDRESS })).resolves.toEqual({
      ok: true,
      model: '751-9301',
      firmware: '31',
    });
    expect(controller.keyInstalled).toBe(false);
    expect(await service.list()).toEqual([]);
  });

  it('asks for the password only when the factory login is refused, and keeps it nowhere', async () => {
    controller.rootPasswords = [PASSWORD];
    const refused = await service.check({ address: ADDRESS });
    expect(refused).toMatchObject({ ok: false, failure: { code: 'password-refused', step: 'check' } });
    const checked = await service.check({ address: ADDRESS, password: PASSWORD });
    expect(checked.ok).toBe(true);
    const id = await start(PASSWORD);
    expect(await settled(id)).toMatchObject({ state: 'done', failure: null });
    await assertNoSecrets(refused, checked);
  });

  it('sets the controller up, removes its own temporary key and tells the person who started it', async () => {
    const done = await settled(await start());
    expect(done).toMatchObject({ state: 'done', step: 'connect', erased: true, name: 'Pool house' });
    expect(done.controllerId).toEqual(expect.any(Number));
    expect(controller.keyInstalled).toBe(false);
    expect(world.managed.secure).toHaveBeenCalled();
    // Securing restarts the controller, so its live values are waited for once more.
    expect(world.managed.live.mock.invocationCallOrder.at(-1)).toBeGreaterThan(
      world.managed.secure.mock.invocationCallOrder[0],
    );
    expect((await world.tables.commissioningSessions.get(done.id))?.setupKey).toBeNull();
    expect(world.context.notifications.dispatch).toHaveBeenCalledWith(
      expect.objectContaining({ recipients: [42], title: 'Pool house ist bereit' }),
    );
    expect(world.context.audit.record).toHaveBeenCalledWith(
      expect.objectContaining({ action: 'wago.commissioning.setup', outcome: 'succeeded' }),
    );
    await assertNoSecrets();
  });

  it('says why a step failed, without any controller output, and succeeds when tried again', async () => {
    controller.failOn = {
      contains: 'runtime-version=0',
      output: `secret ${world.credentials.password}\nWAGO_SETUP_FAIL=docker-start-timeout`,
      exitCode: 1,
    };
    const id = await start();
    const failed = await settled(id);
    expect(failed).toMatchObject({ state: 'failed', erased: true });
    expect(failed.failure).toMatchObject({ code: 'docker-start-timeout', step: 'prepare', exitCode: 1 });
    expect(world.context.logger.error).toHaveBeenCalledWith(expect.stringContaining('code=docker-start-timeout'));
    await assertNoSecrets(failed);
    await expect(service.retry(id, OPERATOR)).resolves.toMatchObject({ ok: true });
    expect(await settled(id)).toMatchObject({ state: 'done', failure: null });
  });

  it('gives an unknown failure its own code with the step and exit code', async () => {
    controller.failOn = { contains: 'docker info', output: 'something nobody expected', exitCode: 77 };
    const failed = await settled(await start());
    expect(failed.failure).toMatchObject({ code: 'step-failed', step: 'prepare', exitCode: 77 });
    expect(JSON.stringify([failed, world.output])).not.toContain('nobody expected');
  });

  it('continues a setup that a restarted server finds running', async () => {
    controller.live = false;
    const id = await start();
    for (let tries = 0; world.managed.live.mock.calls.length === 0 && tries < 1_000; tries++)
      await new Promise((resolve) => setTimeout(resolve, 20));
    service.onModuleDestroy();
    await new Promise((resolve) => setTimeout(resolve, 100));
    expect((await world.tables.commissioningSessions.get(id))?.state).toBe('running');
    controller.live = true;
    service = boot();
    expect(await settled(id)).toMatchObject({ state: 'done' });
  }, 30_000);

  it('refuses a second setup of the same controller', async () => {
    controller.live = false;
    await start();
    await expect(service.start({ address: ADDRESS, name: 'Again' }, OPERATOR)).resolves.toMatchObject({
      ok: false,
      failure: { code: 'controller-busy' },
    });
  });

  it('stops a running setup, takes back what it installed and leaves a known login', async () => {
    controller.live = false;
    const id = await start();
    for (let tries = 0; world.managed.live.mock.calls.length === 0 && tries < 1_000; tries++)
      await new Promise((resolve) => setTimeout(resolve, 20));
    await service.stop(id, OPERATOR);
    for (let tries = 0; (await service.get(id)).state !== 'stopped' && tries < 2_000; tries++)
      await new Promise((resolve) => setTimeout(resolve, 20));
    expect((await service.get(id)).state).toBe('stopped');
    expect(world.wago.revokeEnrollmentById).toHaveBeenCalled();
    expect(world.wago.remove).toHaveBeenCalled();
    expect(await world.tables.managedAccess.find({})).toEqual([]);
    expect(controller.keyInstalled).toBe(false);
    expect(await service.list()).toEqual([]);
    expect((await service.get(id)).leftovers).toBe(false);

    // The next setup of this address must not claim that it already erased something.
    const next = await service.start({ address: ADDRESS, name: 'Pool house' }, OPERATOR);
    expect(next).toMatchObject({ ok: true, setup: { step: 'check', erased: false } });
    const again = next.ok ? next.setup.id : id;
    expect(again).not.toBe(id);
    await service.stop(again, OPERATOR);
    for (let tries = 0; (await service.get(again)).state !== 'stopped' && tries < 2_000; tries++)
      await new Promise((resolve) => setTimeout(resolve, 20));
  }, 60_000);

  it('says that something may be left when a stop cannot reach the controller', async () => {
    controller.live = false;
    const id = await start();
    for (let tries = 0; world.managed.live.mock.calls.length === 0 && tries < 1_000; tries++)
      await new Promise((resolve) => setTimeout(resolve, 20));
    controller.unreachable = true;
    await service.stop(id, OPERATOR);
    for (let tries = 0; (await service.get(id)).state !== 'stopped' && tries < 2_000; tries++)
      await new Promise((resolve) => setTimeout(resolve, 20));
    expect(await service.get(id)).toMatchObject({ state: 'stopped', erased: true, leftovers: true });
  }, 60_000);

  it.each([
    ['not-a-wago-controller', () => void (controller.wago = false)],
    ['controller-unreachable', () => void (controller.unreachable = true)],
    [
      'unsupported-model',
      () => void (controller.identity = fw31IdentityOutput(undefined, undefined, 'CC100-751-9999\0')),
    ],
  ])('refuses before changing anything: %s', async (code, arrange) => {
    arrange();
    await expect(service.start({ address: ADDRESS, name: 'Pool house' }, OPERATOR)).resolves.toMatchObject({
      ok: false,
      failure: { code, step: 'check' },
    });
    expect(controller.keyInstalled).toBe(false);
    expect(await service.list()).toEqual([]);
  });

  it('says which controller it was when a later check fails', async () => {
    controller.failOn = {
      contains: "printf 'IDENTITY",
      output: `IDENTITY\n${controller.identity}END_IDENTITY\nInsufficient runtime storage: /etc`,
      exitCode: 1,
    };
    await expect(service.check({ address: ADDRESS })).resolves.toMatchObject({
      ok: false,
      failure: { code: 'not-enough-storage', controller: { model: '751-9301', firmware: '31' } },
    });
  });

  it('never tries a password on an address outside the private networks', async () => {
    await expect(service.check({ address: '8.8.8.8', password: PASSWORD })).resolves.toMatchObject({ ok: false });
    expect(controller.scripts).toEqual([]);
  });

  it('refuses an MQTT server the controller cannot use', async () => {
    world.context.getMqttServerConfig.mockResolvedValue({ id: 1, host: 'localhost', port: 1883, useTls: false });
    await expect(service.check({ address: ADDRESS })).resolves.toMatchObject({
      ok: false,
      failure: { code: 'mqtt-localhost' },
    });
  });
});
