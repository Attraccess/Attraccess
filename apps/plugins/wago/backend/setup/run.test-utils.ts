/** Runs setups on the fixture controller. Apart from `setup.test-utils.ts`, which the mocked modules come from. */
import { WagoSetupService } from './service';
import { ADDRESS, OPERATOR, type SetupWorld } from './setup.test-utils';

/** The setup service of one server instance, which `close` ends like a shutdown. */
export function bootSetup(world: SetupWorld) {
  const service = new WagoSetupService(
    world.context as never,
    world.wago as never,
    world.managed as never,
    world.artifacts as never,
  );
  service.onApplicationBootstrap();
  return service;
}

export async function until(reached: () => unknown, what = 'The expected state'): Promise<void> {
  for (const deadline = Date.now() + 20_000; Date.now() < deadline;) {
    if (await reached()) return;
    await new Promise((resolve) => setTimeout(resolve, 10));
  }
  throw new Error(`${what} was not reached`);
}

/** Waits until a setup no longer runs and its record, notification and audit entry are written. */
export async function settled(world: SetupWorld, service: WagoSetupService, id: number) {
  await until(async () => (await service.get(id)).state !== 'running', 'The end of the setup');
  await until(
    async () => (await world.tables.deviceOperations.get(`setup:${ADDRESS}`))?.owner == null,
    'The release of the controller',
  );
  return service.get(id);
}

export async function startSetup(service: WagoSetupService, password?: string): Promise<number> {
  const started = await service.start({ address: ADDRESS, name: 'Pool house', password }, OPERATOR);
  if (started.ok === false) throw new Error(started.failure.code);
  return started.setup.id;
}
