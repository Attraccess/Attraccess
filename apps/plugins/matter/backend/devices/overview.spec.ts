// The fabric overview: every battery lowest first (unknown charge last, never 0), its last replacement from storage,
// and every value that is an alarm now. A device that cannot be read is left out.
import {
  createMatterHarness,
  endpoint,
  FABRIC_ID,
  node,
  type MatterHarness,
} from '../testing/matter-harness.test-utils';

const POWER_SOURCE = 0x002f;
const PERCENT = 0x000c;
const LEVEL = 0x000e;
const SMOKE_CO = 0x005c;

const COMMON_DESIGNATION = 0x0014;
const QUANTITY = 0x0019;
/** Power Source features: battery, replaceable. */
const BATTERY = 0b10;
const REPLACEABLE = 0b1000;

const powerSource = (endpointId: number, replaceable = false) =>
  endpoint(endpointId, [POWER_SOURCE], {
    clusters: [
      {
        clusterId: POWER_SOURCE,
        role: 'server',
        revision: 1,
        featureMap: replaceable ? BATTERY | REPLACEABLE : BATTERY,
        attributeIds: replaceable ? [PERCENT, LEVEL, COMMON_DESIGNATION, QUANTITY] : [PERCENT, LEVEL],
        acceptedCommandIds: [],
      },
    ],
  });

const smokeAlarm = (endpointId: number) =>
  endpoint(endpointId, [SMOKE_CO], {
    deviceTypes: [{ deviceTypeId: 0x0076, revision: 1 }],
    clusters: [
      {
        clusterId: SMOKE_CO,
        role: 'server',
        revision: 1,
        featureMap: 0b01,
        attributeIds: [0x0000, 0x0001],
        acceptedCommandIds: [],
      },
    ],
  });

const battery = (endpointId: number, halfPercent: number | null, level = 0) => [
  { endpointId, clusterId: POWER_SOURCE, attributeId: PERCENT, value: halfPercent as never },
  { endpointId, clusterId: POWER_SOURCE, attributeId: LEVEL, value: level as never },
];

describe('Matter device overview', () => {
  let h: MatterHarness;
  beforeEach(() => {
    h = createMatterHarness();
    h.fake.nodes = [
      node('5', { nodeLabel: 'Front door', endpoints: [endpoint(0, [0x0028]), powerSource(1)] }),
      node('6', { nodeLabel: 'Kitchen', endpoints: [endpoint(0, [0x0028]), smokeAlarm(1), powerSource(2)] }),
      node('7', { nodeLabel: 'Workshop', endpoints: [endpoint(0, [0x0028]), powerSource(1, true)] }),
      node('8', { nodeLabel: 'Garage', endpoints: [endpoint(0, [0x0028]), powerSource(1)] }),
    ];
    h.fake.attributes.set('5', battery(1, 160));
    h.fake.attributes.set('6', [
      { endpointId: 1, clusterId: SMOKE_CO, attributeId: 0x0000, value: 1 as never },
      { endpointId: 1, clusterId: SMOKE_CO, attributeId: 0x0001, value: 2 as never },
      ...battery(2, null),
    ]);
    h.fake.attributes.set('7', [
      ...battery(1, 30, 2),
      { endpointId: 1, clusterId: POWER_SOURCE, attributeId: COMMON_DESIGNATION, value: 2 as never },
      { endpointId: 1, clusterId: POWER_SOURCE, attributeId: QUANTITY, value: 4 as never },
    ]);
    // Only its charge level: critical sorts with the empty ones, not after every percentage.
    h.fake.attributes.set('8', battery(1, null, 2));
  });
  afterEach(() => h.close());

  it('lists the batteries lowest first, a battery with only its charge level by that level, and never as 0', async () => {
    const { batteries } = await h.overview.overview();
    expect(batteries.map((row) => [row.name, row.percent, row.chargeLevel, row.attention])).toEqual([
      ['Garage', null, 'critical', true],
      ['Workshop', 15, 'critical', true],
      ['Front door', 80, 'ok', false],
      ['Kitchen', null, 'ok', false],
    ]);
    expect(batteries[1]).toMatchObject({ nodeId: '7', endpointId: 1, lastReplaced: null });
  });

  it('names the battery type and quantity, unknown when the device does not say', async () => {
    const { batteries } = await h.overview.overview();
    expect(batteries.find((row) => row.nodeId === '7')?.batteryType).toBe('4 × AA');
    expect(batteries.find((row) => row.nodeId === '5')?.batteryType).toBeNull();
  });

  it('takes the last replacement from storage', async () => {
    await h.tables.batteryNotices.upsert(
      {
        endpoint: `${FABRIC_ID}:5:1`,
        warningSent: false,
        criticalSent: false,
        replacementSent: false,
        faultSent: false,
        lastPercent: 80,
        replacedAt: '2026-12-01T08:00:00.000Z',
        updatedAt: '2026-12-01T08:00:00.000Z',
      },
      { conflictOn: ['endpoint'], update: ['replacedAt'] },
    );
    const { batteries } = await h.overview.overview();
    expect(batteries.find((row) => row.nodeId === '5')?.lastReplaced).toBe('2026-12-01T08:00:00.000Z');
  });

  it('reads each node once, however many of its endpoints it shows', async () => {
    await h.overview.overview();
    const reads = h.fake.sent('nodes.state.get').map((options) => (options as { params: { nodeId: string } }).params);
    // Node 6 has a smoke alarm and a battery on two endpoints: one read.
    expect(reads.map((params) => params.nodeId).sort()).toEqual(['5', '6', '7', '8']);
  });

  it('lists the values that are an alarm now', async () => {
    const { alarms } = await h.overview.overview();
    expect(alarms).toEqual([
      expect.objectContaining({
        nodeId: '6',
        endpointId: 1,
        name: 'Kitchen',
        profileKey: 'smokeCoAlarm',
        valueKey: 'expressedState',
        value: 'smokeAlarm',
      }),
      expect.objectContaining({ nodeId: '6', profileKey: 'smokeCoAlarm', valueKey: 'smokeState', value: 'critical' }),
    ]);
  });
});
