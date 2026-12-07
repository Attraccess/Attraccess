// A window covering through the device API, the command service and the flow node (ATT-1548): GoToLiftPercentage and
// GoToTiltPercentage are offered only with their lift/tilt and position-aware features, a position set in percent goes
// out in 100ths of a percent, and Up or Down, which only the target position confirms, end unconfirmed on a covering
// that has none.
import type { CommandRefusalReason } from '../../shared/profiles';
import { MatterFlowControlService } from '../flow/control.service';
import { ADMIN, createMatterHarness, endpoint, node, type MatterHarness } from '../testing/matter-harness.test-utils';
import type { ExecuteCommand } from './command.service';

const COVERING = 0x0102;
const OPERATIONAL_STATUS = 0x000a;
const TARGET_LIFT = 0x000b;
const TARGET_TILT = 0x000c;
const CURRENT_LIFT = 0x000e;
const CURRENT_TILT = 0x000f;
const LIFT = 1 << 0;
const TILT = 1 << 1;
const POSITION_AWARE_LIFT = 1 << 2;
const POSITION_AWARE_TILT = 1 << 4;
const ALL = LIFT | TILT | POSITION_AWARE_LIFT | POSITION_AWARE_TILT;

type Invoke = { body: { requestId: string; commandId: number; payload: Record<string, unknown> } };

const uuid = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;

const covering = (featureMap: number) =>
  node('5', {
    endpoints: [
      endpoint(0, [0x0028]),
      endpoint(1, [COVERING], {
        deviceTypes: [{ deviceTypeId: 0x0202, revision: 1 }],
        clusters: [
          {
            clusterId: COVERING,
            role: 'server',
            revision: 5,
            featureMap,
            attributeIds: [OPERATIONAL_STATUS, TARGET_LIFT, TARGET_TILT, CURRENT_LIFT, CURRENT_TILT],
            acceptedCommandIds: [0x00, 0x01, 0x02, 0x05, 0x08],
          },
        ],
      }),
    ],
  });

describe('Matter window covering', () => {
  let h: MatterHarness;
  /** The target lift position the device holds: the confirmation read answers with it. */
  let target: number;

  beforeEach(() => {
    h = createMatterHarness();
    h.fake.nodes = [covering(ALL)];
    target = 5_000;
    h.fake.attributes.set('5', [
      { endpointId: 1, clusterId: COVERING, attributeId: OPERATIONAL_STATUS, value: 0 },
      { endpointId: 1, clusterId: COVERING, attributeId: TARGET_LIFT, value: target },
      { endpointId: 1, clusterId: COVERING, attributeId: CURRENT_LIFT, value: target },
    ]);
    h.fake.handlers['commands.invoke'] = (options) => {
      const { body } = options as unknown as Invoke;
      if (body.commandId === 0x00) target = 0;
      if (body.commandId === 0x05) target = body.payload['liftPercent100thsValue'] as number;
      return { requestId: body.requestId, outcome: 'accepted', acceptedAt: new Date().toISOString(), reportedAt: null };
    };
    h.fake.handlers['attributes.read'] = () => ({
      fabricId: '4242',
      nodeId: '5',
      endpointId: 1,
      observedAt: new Date().toISOString(),
      values: [{ clusterId: COVERING, attributeId: TARGET_LIFT, value: target }],
    });
    h.commands.timings = { invokeDeadlineMs: 1_000, confirmationWindowMs: 10, readDeadlineMs: 1_000 };
  });
  afterEach(() => h.close());

  const command = (n: number, profileCommandId: string, args: Record<string, number> = {}): ExecuteCommand => ({
    commandId: uuid(n),
    nodeId: '5',
    endpointId: 1,
    profileKey: 'windowCovering',
    profileCommandId,
    args,
    confirmed: true,
    origin: 'direct',
    actor: ADMIN,
  });

  const offered = async () => {
    const view = await h.state.read('5', 1);
    const commands = view.capabilities.find((capability) => capability.key === 'windowCovering')?.commands ?? [];
    return commands.filter((entry) => entry.available).map((entry) => entry.id);
  };

  const settled = async (commandId: string) => {
    for (let i = 0; i < 200 && h.commands.get(commandId)?.result === null; i += 1) {
      await new Promise((resolve) => setTimeout(resolve, 5));
      await h.commands.idle();
    }
    return h.commands.get(commandId);
  };

  it('offers lift and tilt positions only with their position-aware features', async () => {
    expect(await offered()).toEqual(
      expect.arrayContaining(['upOrOpen', 'downOrClose', 'stopMotion', 'goToLiftPercentage', 'goToTiltPercentage']),
    );
    h.fake.nodes = [covering(LIFT | TILT)];
    expect(await offered()).toEqual(['upOrOpen', 'downOrClose', 'stopMotion']);
    const refused = await h.commands.execute(command(1, 'goToLiftPercentage', { liftPercent100thsValue: 2_500 })).then(
      () => undefined,
      (error: { reason: CommandRefusalReason }) => error.reason,
    );
    expect(refused).toBe('unsupported_feature');
    expect(h.fake.sent('commands.invoke')).toHaveLength(0);
  });

  it('sends a position set in percent as 100ths of a percent, and confirms it by the target position', async () => {
    const flow = new MatterFlowControlService(h.reads, h.state, h.commands);
    const result = await flow.execute(
      {
        id: 'node-1',
        data: {
          nodeId: '5',
          endpointIds: [1],
          command: 'windowCovering.goToLiftPercentage',
          arg_liftPercent100thsValue: 25,
        },
      },
      {},
      { flowRunId: 'run-1' },
    );
    expect((h.fake.sent('commands.invoke') as unknown as Invoke[]).map(({ body }) => body.payload)).toEqual([
      { liftPercent100thsValue: 2_500 },
    ]);
    expect(result.outputHandle).toBe('confirmed');
  });

  it('confirms Up by the target position when the covering knows its lift position', async () => {
    await h.commands.execute(command(1, 'upOrOpen'));
    expect(await settled(uuid(1))).toMatchObject({ result: 'confirmed', reportedValue: 0 });
  });

  it('ends Up and Down unconfirmed once accepted when the covering has no target position, reading nothing', async () => {
    h.fake.nodes = [covering(LIFT)];
    expect(await h.commands.execute(command(1, 'upOrOpen'))).toMatchObject({ result: 'unconfirmed' });
    expect(await h.commands.execute(command(2, 'downOrClose'))).toMatchObject({ result: 'unconfirmed' });
    await h.commands.idle();
    expect(h.fake.sent('commands.invoke')).toHaveLength(2);
    expect(h.fake.sent('attributes.read')).toHaveLength(0);
  });
});
