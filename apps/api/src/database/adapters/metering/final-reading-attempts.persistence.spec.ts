// How often the final meter reading is tried when a session ends although its device failed (ATT-1760).
import { Resource, ResourceMeteringSession } from '@attraccess/database-entities';
import {
  BillingTransactionStatus,
  EndedDespiteDevice,
  ResourceMeteringSessionStatus,
  ResourceFlowNodeType,
} from '@attraccess/application-models';
import { ExternalEffectFailureError } from '../../../resources/flows/errors/external-effect-failure.error';
import { closeMeteringFixture, resetTestFixture } from './fixtures/setup.test-fixture';
import { createFlowDefinedMeteringFixture } from './fixtures/flow-defined-meters.test-fixture';

jest.setTimeout(60_000);

describe('The final reading of a meter that does not answer', () => {
  const scope = createFlowDefinedMeteringFixture();

  beforeEach(async () => {
    await resetTestFixture(scope);
    await scope.seedMeter({}, { finalAttempts: 3, finalRetryDelaySeconds: 0 });
  });
  afterEach(async () => {
    scope.usage?.onModuleDestroy();
    await closeMeteringFixture(scope);
    jest.restoreAllMocks();
  });

  const start = async (maxParallelSessions: number) => {
    await scope.source.getRepository(Resource).update(1, { maxParallelSessions });
    scope.onStart = ({ complete }) => complete({ kind: 'ready', baseline: { value: '100' } });
    const session = await scope.usage.startSession(1, scope.users[0], {} as never);
    scope.onCollect = async () => {
      throw new Error('meter unreachable');
    };
    return session;
  };
  const failStopFlow = () => {
    const run = scope.flows.runFlow.getMockImplementation() as (...args: unknown[]) => Promise<unknown[]>;
    scope.flows.runFlow.mockImplementation(async (...args: unknown[]) => {
      if (args[1] === ResourceFlowNodeType.INPUT_RESOURCE_USAGE_STOPPED)
        throw new ExternalEffectFailureError('offline', new Error('offline'), 'transport-dispatch');
      return run(...args);
    });
  };
  const finalReadings = () => scope.log.filter((entry) => entry === 'meter:final').length;

  it.each([
    ['for one session', 1],
    ['in segments of a shared machine', 2],
  ])(
    'is not retried after the given time, else as often as the meter says, when read %s',
    async (_how, maxParallelSessions) => {
      const { id } = await start(maxParallelSessions);
      expect((await scope.sessionOf(id)).accounting === 'segmented').toBe(maxParallelSessions > 1);

      const readingsUntil = async (retryUntil?: Date) => {
        scope.log.length = 0;
        await scope.metering.collectFinal(id, new Date(), retryUntil);
        return finalReadings();
      };
      expect(await readingsUntil(new Date())).toBe(1);
      expect(await readingsUntil(new Date(Date.now() + 60_000))).toBe(3);
      expect(await readingsUntil()).toBe(3);
    },
  );

  it.each([
    ['one person', 1],
    ['several people', 2],
  ])('does not keep a session on a machine for %s running', async (_who, maxParallelSessions) => {
    const { id } = await start(maxParallelSessions);
    failStopFlow();

    const ended = await scope.usage.endSession(1, scope.users[0], { usageId: id, force: true } as never);

    expect(ended).toMatchObject({ id, endTime: expect.any(Date), endedDespite: EndedDespiteDevice.FORCED });
    // Every try fails at once here, so all of them fit in the short time a person waits.
    expect(finalReadings()).toBe(3);
    // The session is billed; the energy stays open until the meter answers.
    expect((await scope.items(id)).transaction.status).toBe(BillingTransactionStatus.Completed);
    expect(await scope.source.getRepository(ResourceMeteringSession).findOneByOrFail({ usageId: id })).toMatchObject({
      status: ResourceMeteringSessionStatus.Pending,
    });
  });
});
