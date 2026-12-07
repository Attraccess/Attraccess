// A fan through the device API and the command service (ATT-1548 QA): the modes offered and taken are the ones its
// FanModeSequence allows, and mode and speed are attribute writes, not invokes.
import type { CommandRefusalReason } from '../../shared/profiles';
import { ADMIN, createMatterHarness, endpoint, node, type MatterHarness } from '../testing/matter-harness.test-utils';
import type { ExecuteCommand } from './command.service';

const FAN = 0x0202;
const FAN_MODE = 0x0000;
const FAN_MODE_SEQUENCE = 0x0001;
const PERCENT_SETTING = 0x0002;
const PERCENT_CURRENT = 0x0003;
/** FanModeSequence OffLowMedHighAuto: Off, Low, Medium, High and Auto; no On, no Smart. */
const OFF_LOW_MED_HIGH_AUTO = 2;

const uuid = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;

describe('Matter fan', () => {
  let h: MatterHarness;

  beforeEach(() => {
    h = createMatterHarness();
    h.fake.nodes = [
      node('5', {
        endpoints: [
          endpoint(0, [0x0028]),
          endpoint(1, [FAN], {
            deviceTypes: [{ deviceTypeId: 0x002b, revision: 1 }],
            clusters: [
              {
                clusterId: FAN,
                role: 'server',
                revision: 4,
                featureMap: 0b11,
                attributeIds: [FAN_MODE, FAN_MODE_SEQUENCE, PERCENT_SETTING, PERCENT_CURRENT],
                acceptedCommandIds: [],
              },
            ],
          }),
        ],
      }),
    ];
    h.fake.attributes.set('5', [
      { endpointId: 1, clusterId: FAN, attributeId: FAN_MODE, value: 0 },
      { endpointId: 1, clusterId: FAN, attributeId: FAN_MODE_SEQUENCE, value: OFF_LOW_MED_HIGH_AUTO },
      { endpointId: 1, clusterId: FAN, attributeId: PERCENT_SETTING, value: 0 },
      { endpointId: 1, clusterId: FAN, attributeId: PERCENT_CURRENT, value: 0 },
    ]);
    h.fake.handlers['attributes.write'] = (options) => ({
      requestId: (options as unknown as { body: { requestId: string } }).body.requestId,
      outcome: 'accepted',
      acceptedAt: new Date().toISOString(),
      reportedAt: null,
    });
    h.commands.timings = { invokeDeadlineMs: 1_000, confirmationWindowMs: 10_000, readDeadlineMs: 1_000 };
  });
  afterEach(() => h.close());

  const setMode = (n: number, mode: number): ExecuteCommand => ({
    commandId: uuid(n),
    nodeId: '5',
    endpointId: 1,
    profileKey: 'fan',
    profileCommandId: 'setMode',
    args: { mode },
    confirmed: true,
    origin: 'direct',
    actor: ADMIN,
  });

  it('offers only the modes of its FanModeSequence', async () => {
    const view = await h.state.read('5', 1);
    const fan = view.capabilities.find((capability) => capability.key === 'fan');
    const mode = fan?.commands.find((command) => command.id === 'setMode')?.arguments[0];
    expect(mode?.options).toEqual([0, 1, 2, 3, 5]);
  });

  it('writes an allowed mode and refuses one outside the sequence without sending it', async () => {
    await h.commands.execute(setMode(1, 3));
    const refused = await h.commands.execute(setMode(2, 4)).then(
      () => undefined,
      (error: { reason: CommandRefusalReason }) => error.reason,
    );
    expect(refused).toBe('invalid_arguments');
    expect(h.fake.sent('attributes.write')).toHaveLength(1);
    expect(h.fake.sent('commands.invoke')).toHaveLength(0);
  });

  it('writes the mode to FanMode and the speed to PercentSetting, with the value as given', async () => {
    await h.commands.execute(setMode(1, 3));
    await h.commands.execute({
      ...setMode(2, 0),
      profileCommandId: 'setSpeed',
      args: { percent: 40 },
    });
    const bodies = (h.fake.sent('attributes.write') as unknown as { body: Record<string, unknown> }[]).map(
      ({ body }) => body,
    );
    expect(bodies).toEqual([
      expect.objectContaining({ endpointId: 1, clusterId: FAN, attributeId: FAN_MODE, value: 3 }),
      expect.objectContaining({ endpointId: 1, clusterId: FAN, attributeId: PERCENT_SETTING, value: 40 }),
    ]);
  });
});
