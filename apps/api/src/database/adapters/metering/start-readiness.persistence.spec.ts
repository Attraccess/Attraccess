import { ResourceFlowEdge, ResourceFlowNode, ResourceMeter } from '@attraccess/database-entities';
import { closeMeteringFixture, resetTestFixture } from './fixtures/setup.test-fixture';
import { createFlowDefinedMeteringFixture } from './fixtures/flow-defined-meters.test-fixture';

jest.setTimeout(30_000);

describe('Start readiness agrees with the start', () => {
  const scope = createFlowDefinedMeteringFixture();

  beforeEach(async () => {
    await resetTestFixture(scope);
  });

  afterEach(async () => {
    scope.usage?.onModuleDestroy();
    await closeMeteringFixture(scope);
    jest.restoreAllMocks();
  });

  const setRate = (creditsPerUnit: number) => scope.source.getRepository(ResourceMeter).update(1, { creditsPerUnit });

  it.each<[string, boolean, () => Promise<unknown>]>([
    ['a billed meter without flow nodes', false, async () => undefined],
    [
      'a billed meter whose start never acknowledges',
      false,
      async () => {
        await scope.seedMeter();
        await scope.source.getRepository(ResourceFlowEdge).delete('e1');
      },
    ],
    [
      'a billed meter that cannot be collected',
      false,
      async () => {
        await scope.seedMeter();
        await scope.source.getRepository(ResourceFlowNode).delete(['collect', 'report']);
      },
    ],
    ['a configured billed meter', true, () => scope.seedMeter()],
    ['an unconfigured tracking-only meter', true, () => setRate(0)],
    [
      'an archived unconfigured meter',
      true,
      () => scope.source.getRepository(ResourceMeter).update(1, { archivedAt: new Date() }),
    ],
  ])('%s', async (_name, ready, arrange) => {
    await arrange();

    const refusals = await scope.usage.findStartSetupRefusals(1);
    const start = scope.usage.startSession(1, scope.users[0], {} as never);

    expect(refusals.length === 0).toBe(ready);
    if (ready) await expect(start).resolves.toMatchObject({ endTime: null });
    else {
      expect(refusals).toEqual([
        expect.objectContaining({ code: 'METER_NOT_CONFIGURED', meterId: 1, meterName: 'Energy (kWh)' }),
      ]);
      expect(refusals[0].problems.length).toBeGreaterThan(0);
      await expect(start).rejects.toThrow('METER_INITIALIZATION_FAILED: METER_NOT_CONFIGURED: Energy (kWh)');
    }
  });
});
