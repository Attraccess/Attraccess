// A valve through the command service (ATT-1548 QA): a target level between the device's LevelStep steps is moved to
// the nearest step before it is sent, since the device refuses it otherwise; a level on a step goes out unchanged.
import { ADMIN, createMatterHarness, endpoint, node, type MatterHarness } from '../testing/matter-harness.test-utils';
import type { ExecuteCommand } from './command.service';

const VALVE = 0x0081;
const CURRENT_STATE = 0x0004;
const CURRENT_LEVEL = 0x0006;
const LEVEL_STEP = 0x000a;
const LEVEL_FEATURE = 1 << 1;

type Invoke = { body: { requestId: string; commandId: number; payload: Record<string, unknown> } };

const uuid = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;

describe('Matter valve commands', () => {
  let h: MatterHarness;

  beforeEach(() => {
    h = createMatterHarness();
    h.fake.nodes = [
      node('5', {
        endpoints: [
          endpoint(0, [0x0028]),
          endpoint(1, [VALVE], {
            deviceTypes: [{ deviceTypeId: 0x0042, revision: 1 }],
            clusters: [
              {
                clusterId: VALVE,
                role: 'server',
                revision: 1,
                featureMap: LEVEL_FEATURE,
                attributeIds: [CURRENT_STATE, CURRENT_LEVEL, LEVEL_STEP],
                acceptedCommandIds: [0x00, 0x01],
              },
            ],
          }),
        ],
      }),
    ];
    h.fake.attributes.set('5', [
      { endpointId: 1, clusterId: VALVE, attributeId: CURRENT_STATE, value: 0 },
      { endpointId: 1, clusterId: VALVE, attributeId: CURRENT_LEVEL, value: 0 },
      { endpointId: 1, clusterId: VALVE, attributeId: LEVEL_STEP, value: 10 },
    ]);
    h.fake.handlers['commands.invoke'] = (options) => ({
      requestId: (options as unknown as Invoke).body.requestId,
      outcome: 'accepted',
      acceptedAt: new Date().toISOString(),
      reportedAt: null,
    });
    h.commands.timings = { invokeDeadlineMs: 1_000, confirmationWindowMs: 10_000, readDeadlineMs: 1_000 };
  });
  afterEach(() => h.close());

  const open = (n: number, targetLevel: number): ExecuteCommand => ({
    commandId: uuid(n),
    nodeId: '5',
    endpointId: 1,
    profileKey: 'valve',
    profileCommandId: 'open',
    args: { targetLevel },
    confirmed: true,
    origin: 'direct',
    actor: ADMIN,
  });
  const sentLevels = () =>
    (h.fake.sent('commands.invoke') as unknown as Invoke[]).map(({ body }) => body.payload['targetLevel']);

  it.each([
    [55, 60],
    [50, 50],
    [3, 10],
    [100, 100],
  ])('sends a target level of %i as %i', async (requested, sent) => {
    await h.commands.execute(open(1, requested));
    expect(sentLevels()).toEqual([sent]);
  });
});
