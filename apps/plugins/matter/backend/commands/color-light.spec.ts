// A colour light through the device API, the command service and the flow node (ATT-1548): a colour temperature set in
// kelvin goes out in mireds, clamped to the light's physical range, and hue/saturation and XY are offered only with
// their features.
import type { CommandRefusalReason } from '../../shared/profiles';
import { MatterFlowControlService } from '../flow/control.service';
import { ADMIN, createMatterHarness, endpoint, node, type MatterHarness } from '../testing/matter-harness.test-utils';

const COLOR = 0x0300;
const CURRENT_HUE = 0x0000;
const CURRENT_SATURATION = 0x0001;
const CURRENT_X = 0x0003;
const CURRENT_Y = 0x0004;
const MIREDS = 0x0007;
const COLOR_MODE = 0x0008;
const PHYSICAL_MIN = 0x400b;
const PHYSICAL_MAX = 0x400c;
const HUE_SATURATION = 1 << 0;
const XY = 1 << 3;
const COLOR_TEMPERATURE = 1 << 4;
/** 6535 K and 2700 K. */
const MIN_MIREDS = 153;
const MAX_MIREDS = 370;

type Invoke = { body: { requestId: string; commandId: number; payload: Record<string, unknown> } };

const light = (featureMap: number) =>
  node('5', {
    endpoints: [
      endpoint(0, [0x0028]),
      endpoint(1, [COLOR], {
        deviceTypes: [{ deviceTypeId: 0x010d, revision: 1 }],
        clusters: [
          {
            clusterId: COLOR,
            role: 'server',
            revision: 6,
            featureMap,
            attributeIds: [
              CURRENT_HUE,
              CURRENT_SATURATION,
              CURRENT_X,
              CURRENT_Y,
              MIREDS,
              COLOR_MODE,
              PHYSICAL_MIN,
              PHYSICAL_MAX,
            ],
            acceptedCommandIds: [0x06, 0x07, 0x0a],
          },
        ],
      }),
    ],
  });

describe('Matter colour light', () => {
  let h: MatterHarness;

  beforeEach(() => {
    h = createMatterHarness();
    h.fake.nodes = [light(COLOR_TEMPERATURE)];
    h.fake.attributes.set('5', [
      { endpointId: 1, clusterId: COLOR, attributeId: COLOR_MODE, value: 2 },
      { endpointId: 1, clusterId: COLOR, attributeId: MIREDS, value: 250 },
      { endpointId: 1, clusterId: COLOR, attributeId: PHYSICAL_MIN, value: MIN_MIREDS },
      { endpointId: 1, clusterId: COLOR, attributeId: PHYSICAL_MAX, value: MAX_MIREDS },
    ]);
    let mireds = 250;
    h.fake.handlers['commands.invoke'] = (options) => {
      const { body } = options as unknown as Invoke;
      mireds = (body.payload['colorTemperatureMireds'] as number | undefined) ?? mireds;
      return { requestId: body.requestId, outcome: 'accepted', acceptedAt: new Date().toISOString(), reportedAt: null };
    };
    h.fake.handlers['attributes.read'] = () => ({
      fabricId: '4242',
      nodeId: '5',
      endpointId: 1,
      observedAt: new Date().toISOString(),
      values: [{ clusterId: COLOR, attributeId: MIREDS, value: mireds }],
    });
    h.commands.timings = { invokeDeadlineMs: 1_000, confirmationWindowMs: 10, readDeadlineMs: 1_000 };
  });
  afterEach(() => h.close());

  const offered = async () => {
    const view = await h.state.read('5', 1);
    const commands = view.capabilities.find((capability) => capability.key === 'colorLight')?.commands ?? [];
    return commands.filter((entry) => entry.available).map((entry) => entry.id);
  };

  it('offers hue/saturation and XY only with their features', async () => {
    expect(await offered()).toEqual(['moveToColorTemperature']);
    h.fake.nodes = [light(COLOR_TEMPERATURE | HUE_SATURATION | XY)];
    expect(await offered()).toEqual(['moveToColorTemperature', 'moveToHueAndSaturation', 'moveToColor']);
    h.fake.nodes = [light(COLOR_TEMPERATURE)];
    const refused = await h.commands
      .execute({
        commandId: '00000000-0000-4000-8000-000000000001',
        nodeId: '5',
        endpointId: 1,
        profileKey: 'colorLight',
        profileCommandId: 'moveToHueAndSaturation',
        args: { hue: 10, saturation: 200 },
        confirmed: true,
        origin: 'direct',
        actor: ADMIN,
      })
      .then(
        () => undefined,
        (error: { reason: CommandRefusalReason }) => error.reason,
      );
    expect(refused).toBe('unsupported_feature');
  });

  it.each([
    // 10 000 K is 100 mireds, cooler than the light can: its coolest.
    [10_000, MIN_MIREDS],
    // 2 000 K is 500 mireds, warmer than the light can: its warmest.
    [2_000, MAX_MIREDS],
    // 4 000 K is 250 mireds, inside its range.
    [4_000, 250],
  ])('sends %i K as %i mireds, within the physical range', async (kelvin, mireds) => {
    const flow = new MatterFlowControlService(h.reads, h.state, h.commands);
    const result = await flow.execute(
      {
        id: 'node-1',
        data: {
          nodeId: '5',
          endpointIds: [1],
          command: 'colorLight.moveToColorTemperature',
          arg_colorTemperatureMireds: kelvin,
        },
      },
      {},
      { flowRunId: `run-${kelvin}` },
    );
    expect(result.outputHandle).toBe('confirmed');
    expect((h.fake.sent('commands.invoke') as unknown as Invoke[]).map(({ body }) => body)).toEqual([
      expect.objectContaining({
        commandId: 0x0a,
        payload: { optionsMask: {}, optionsOverride: {}, colorTemperatureMireds: mireds, transitionTime: 0 },
      }),
    ]);
  });
});
