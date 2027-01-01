import { fw31IdentityOutput } from '../fixtures/fw31-identity';
import { bootSetup, settled, startSetup } from './run.test-utils';
import type { WagoSetupService } from './service';
import { ADDRESS, OPERATOR, controller, resetController, setupWorld, type SetupWorld } from './setup.test-utils';

jest.mock('../ssh/session', () => jest.requireActual('./setup.test-utils').sessionMock());
jest.mock('../ssh/host-identity', () => jest.requireActual('./setup.test-utils').hostIdentityMock());
jest.mock('./recognise', () => jest.requireActual('./setup.test-utils').recogniseMock());
jest.mock('./sleep', () => jest.requireActual('./setup.test-utils').sleepMock());

const PASSWORD = 'the persons own password';

describe('setting up a controller', () => {
  let world: SetupWorld;
  let service: WagoSetupService;

  beforeEach(() => {
    resetController();
    world = setupWorld();
    service = bootSetup(world);
  });
  afterEach(() => service.onModuleDestroy());

  const ended = (id: number) => settled(world, service, id);
  const start = (password?: string) => startSetup(service, password);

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
    expect(await ended(id)).toMatchObject({ state: 'done', failure: null });
    await assertNoSecrets(refused, checked);
  });

  it('sets the controller up, removes its own temporary key and tells the person who started it', async () => {
    const done = await ended(await start());
    expect(done).toMatchObject({ state: 'done', step: 'connect', erased: true, name: 'Pool house' });
    expect(done.controllerId).toEqual(expect.any(Number));
    expect(controller.keyInstalled).toBe(false);
    // Password login is off; only the stored key gets in, and the password is kept for the local console.
    expect(controller).toMatchObject({ secured: true, rootPasswords: [] });
    const [access] = await world.tables.managedAccess.find({});
    expect(access).toMatchObject({ state: 'root-key', controllerId: done.controllerId });
    expect(world.access.secrets(access)).toMatchObject({ rootPassword: controller.recovery });
    expect((await world.tables.commissioningSessions.get(done.id))?.setupKey).toBeNull();
    expect(world.context.notifications.dispatch).toHaveBeenCalledWith(
      expect.objectContaining({ recipients: [42], title: 'Pool house ist bereit' }),
    );
    expect(world.context.audit.record).toHaveBeenCalledWith(
      expect.objectContaining({ action: 'wago.commissioning.setup', outcome: 'succeeded' }),
    );
    await assertNoSecrets();
  });

  it('sets a registered controller up again and keeps it as the same device', async () => {
    const first = await ended(await start());
    const controllerId = first.controllerId as number;
    const [before] = await world.tables.controllers.find({});
    await expect(service.check({ address: ADDRESS })).resolves.toMatchObject({
      ok: false,
      failure: { code: 'already-set-up' },
    });
    await expect(service.check({ address: ADDRESS, controllerId })).resolves.toMatchObject({ ok: true });
    const second = await service.start({ address: ADDRESS, name: 'Pool house', controllerId }, OPERATOR);
    expect(second.ok).toBe(true);
    const again = await ended((second as { setup: { id: number } }).setup.id);
    expect(again.failure).toBeNull();
    expect(again).toMatchObject({ state: 'done', controllerId });
    expect(await world.tables.controllers.find({})).toEqual([
      expect.objectContaining({ id: controllerId, hardwareId: before.hardwareId, trustState: 'claimed' }),
    ]);
    const rows = await world.tables.managedAccess.find({});
    expect(rows).toEqual([expect.objectContaining({ state: 'root-key', controllerId })]);
    expect(controller).toMatchObject({ secured: true, rootPasswords: [] });
  });

  it('sets up a controller from before storage version 6 again, with its own password login', async () => {
    const first = await ended(await start());
    const controllerId = first.controllerId as number;
    const [row] = await world.tables.managedAccess.find({});
    const secrets = world.access.secrets(row) as { hardwareId: string; privateKey: string; rootPassword: string };
    await world.tables.managedAccess.update(
      { sessionId: row.sessionId },
      {
        state: 'managed',
        encryptedCredentials: world.context.secrets.encrypt(
          JSON.stringify({ ...secrets, rootPassword: undefined, recoveryPassword: secrets.rootPassword }),
        ),
      },
    );
    controller.rootPasswords = [secrets.rootPassword];
    controller.keyInstalled = false;
    await expect(service.check({ address: ADDRESS, controllerId })).resolves.toMatchObject({ ok: true });
  });

  it('does not take over a controller whose host key is another one', async () => {
    const first = await ended(await start());
    const controllerId = first.controllerId as number;
    controller.fingerprint = `SHA256:${'C'.repeat(43)}`;
    controller.rootPasswords = ['wago'];
    await expect(service.check({ address: '10.99.0.8', controllerId })).resolves.toMatchObject({
      ok: false,
      failure: { code: 'controller-changed' },
    });
    await expect(service.check({ address: ADDRESS, controllerId: controllerId + 1 })).resolves.toMatchObject({
      ok: false,
      failure: { code: 'controller-changed' },
    });
  });

  it('says why a step failed, without any controller output, and succeeds when tried again', async () => {
    controller.failOn = {
      contains: 'runtime-version=0',
      output: `secret ${world.credentials.password}\nWAGO_SETUP_FAIL=docker-start-timeout`,
      exitCode: 1,
    };
    const id = await start();
    const failed = await ended(id);
    expect(failed).toMatchObject({ state: 'failed', erased: true });
    expect(failed.failure).toMatchObject({ code: 'docker-start-timeout', step: 'prepare', exitCode: 1 });
    expect(world.context.logger.error).toHaveBeenCalledWith(expect.stringContaining('code=docker-start-timeout'));
    await assertNoSecrets(failed);
    await expect(service.retry(id, OPERATOR)).resolves.toMatchObject({ ok: true });
    expect(await ended(id)).toMatchObject({ state: 'done', failure: null });
  });

  it('gives an unknown failure its own code with the step and exit code', async () => {
    controller.failOn = { contains: 'attraccess-wago-removal', output: 'something nobody expected', exitCode: 77 };
    const failed = await ended(await start());
    expect(failed.failure).toMatchObject({ code: 'step-failed', step: 'prepare', exitCode: 77 });
    expect(JSON.stringify([failed, world.output])).not.toContain('nobody expected');
  });

  it('continues a setup that a restarted server finds running', async () => {
    controller.live = false;
    const id = await start();
    for (let tries = 0; world.wago.values.reportedSince.mock.calls.length === 0 && tries < 1_000; tries++)
      await new Promise((resolve) => setTimeout(resolve, 20));
    service.onModuleDestroy();
    await new Promise((resolve) => setTimeout(resolve, 100));
    expect((await world.tables.commissioningSessions.get(id))?.state).toBe('running');
    controller.live = true;
    service = bootSetup(world);
    expect(await ended(id)).toMatchObject({ state: 'done' });
  }, 30_000);

  it('refuses a second setup of the same controller', async () => {
    controller.live = false;
    await start();
    await expect(service.start({ address: ADDRESS, name: 'Again' }, OPERATOR)).resolves.toMatchObject({
      ok: false,
      failure: { code: 'controller-busy' },
    });
  });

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

  it.each([
    ['mqtt-not-chosen', () => void world.context.getMqttServerConfig.mockResolvedValue(null as never)],
    [
      'mqtt-no-provisioner',
      () =>
        void world.context.getMqttCredentialProvisioning.mockReturnValue({
          availableProviders: async () => [],
        } as never),
    ],
    ['runtime-missing', () => void world.artifacts.current.mockResolvedValue(null as never)],
    ['login-rights', () => void (controller.failOn = { contains: 'true\n', output: 'sudo: not allowed', exitCode: 1 })],
    [
      'sd-card',
      () => void (controller.failOn = { contains: "printf 'IDENTITY", output: 'WAGO_SETUP_FAIL=sd-card', exitCode: 1 }),
    ],
    [
      'mqtt-certificate',
      () =>
        void (controller.failOn = {
          contains: "printf 'IDENTITY",
          output: 'WAGO_SETUP_FAIL=mqtt-certificate',
          exitCode: 1,
        }),
    ],
  ])('refuses before it erases anything: %s', async (code, arrange) => {
    arrange();
    await expect(service.start({ address: ADDRESS, name: 'Pool house' }, OPERATOR)).resolves.toMatchObject({
      ok: false,
      failure: { code, step: 'check' },
    });
    expect(controller.keyInstalled).toBe(false);
    expect(await world.tables.commissioningSessions.find({})).toEqual([]);
  });

  it('sends nothing to a device that is not a WAGO controller, and an entered password only when it is needed', async () => {
    controller.wago = false;
    await service.check({ address: ADDRESS, password: PASSWORD });
    await service.blink({ address: ADDRESS, password: PASSWORD });
    expect(controller.passwordsSeen).toEqual([]);
    controller.wago = true;
    await service.check({ address: ADDRESS, password: PASSWORD });
    expect(new Set(controller.passwordsSeen)).toEqual(new Set(['wago']));
  });

  it('keeps every secret out of what people and logs see, whichever step fails', async () => {
    const leak = [PASSWORD, world.credentials.password, world.credentials.claimSecret, controller.recovery].join(' ');
    const output = `${leak} -----BEGIN PRIVATE KEY-----`;
    controller.rootPasswords = [PASSWORD];
    const seen: unknown[] = [];
    controller.failOn = { contains: "printf 'IDENTITY", output, exitCode: 1 };
    seen.push(await service.check({ address: ADDRESS, password: PASSWORD }));
    controller.failOn = { contains: 'run-green', output, exitCode: 1 };
    seen.push(await service.blink({ address: ADDRESS, password: PASSWORD }));
    controller.failOn = { contains: 'attraccess-wago-removal', output, exitCode: 1 };
    const id = await start(PASSWORD);
    seen.push(await ended(id));
    for (const contains of ['Incomplete runtime upload', 'chown 10001:10001', '"$hook" start']) {
      controller.failOn = { contains, output, exitCode: 1 };
      await service.retry(id, OPERATOR);
      const failed = await ended(id);
      expect([contains, failed.state]).toEqual([contains, 'failed']);
      seen.push(failed);
    }
    world.harden.mockRejectedValueOnce(new Error(output));
    await service.retry(id, OPERATOR);
    seen.push(await ended(id));
    expect(seen.at(-1)).toMatchObject({ state: 'failed', failure: { code: 'secure-access-failed' } });
    controller.failOn = { contains: 'attraccess-wago-removal', output, exitCode: 1 };
    await service.stop(id, OPERATOR);
    seen.push(await ended(id));
    await assertNoSecrets(seen);
    expect(JSON.stringify(world.output)).not.toContain(controller.recovery);
  });

  it('opens the failed setup from its notification', async () => {
    controller.failOn = { contains: 'runtime-version=0', output: '', exitCode: 1 };
    await ended(await start());
    expect(world.context.notifications.dispatch).toHaveBeenCalledWith(
      expect.objectContaining({ recipients: [42], url: expect.stringContaining('/devices/new/wago') }),
    );
  });
});
