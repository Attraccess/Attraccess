// The standard profiles end to end: live inventory → profiles on the node detail, current values of the mapped clusters
// → state keys, cumulative energy resets → counter events, and the normalized capabilities on the state read.
import type { DeviceStatePayload } from '@attraccess/matter-contract';
import { CLIMATE_SENSOR, MALFORMED_DEVICE, SMART_PLUG, type EndpointFixture } from '../profiles/conformance.test-utils';
import { createMatterHarness, endpoint, health, node, type MatterHarness } from '../testing/matter-harness.test-utils';
import { MatterDevicesController } from './controller';

const T0 = Date.parse('2026-12-04T10:00:00.000Z');
const at = (ms: number) => new Date(T0 + ms).toISOString();

function endpointOf(endpointId: number, fixture: EndpointFixture) {
  return endpoint(endpointId, [], {
    deviceTypes: fixture.deviceTypeIds.map((deviceTypeId) => ({ deviceTypeId, revision: 1 })),
    clusters: fixture.clusters.map((cluster) => ({
      clusterId: cluster.clusterId,
      role: 'server' as const,
      revision: 1,
      featureMap: cluster.featureMap ?? 0,
      attributeIds: [...cluster.attributeIds],
      acceptedCommandIds: [...cluster.acceptedCommandIds],
    })),
  });
}

describe('Matter standard profiles on the device API', () => {
  let h: MatterHarness;
  let controller: MatterDevicesController;

  beforeEach(() => {
    h = createMatterHarness();
    controller = new MatterDevicesController(h.reads, h.state, h.history, h.labels);
    h.fake.nodes = [
      node('5', {
        vendorId: 0xfff1,
        productId: 0x8001,
        endpoints: [endpoint(0, [0x0028]), endpointOf(1, SMART_PLUG), endpointOf(2, CLIMATE_SENSOR)],
      }),
    ];
  });
  afterEach(() => h.close());

  const values = (entries: { clusterId: number; attributeId: number; value: unknown }[], endpointId: number) =>
    entries.map((entry) => ({ endpointId, ...entry, value: entry.value as DeviceStatePayload['value'] }));
  const hold = (plug: Parameters<typeof values>[0], sensor: Parameters<typeof values>[0] = []) =>
    h.fake.attributes.set('5', [...values(plug, 1), ...values(sensor, 2)]);
  const capabilities = async (endpointId: number) =>
    (await controller.endpointState('5', String(endpointId))).capabilities;
  const valueOf = (list: Awaited<ReturnType<typeof capabilities>>, profile: string, key: string) =>
    list.find((entry) => entry.key === profile)?.values.find((value) => value.key === key);

  it('lists every matched profile and the primary profile on the node detail', async () => {
    const [root, plug, sensor] = (await controller.getNode('5')).endpoints;
    expect(root.profile).toBe('generic');
    expect(root.profiles.map((profile) => profile.key)).toEqual(['reachability', 'health']);
    expect(plug.profile).toBe('onOff');
    expect(plug.profiles.map((profile) => profile.key)).toEqual([
      'onOff',
      'temperature',
      'electricalEnergy',
      'electricalPower',
      'health',
    ]);
    expect(plug.profiles[0]).toMatchObject({
      variant: 'plug',
      support: 'supported',
      tested: 'not_tested',
      safetyClass: 'non_safety',
      commands: [
        { id: 'on', available: true },
        { id: 'off', available: true },
        { id: 'toggle', available: true },
      ],
    });
    // A Temperature Sensor (listed first) with humidity is a temperature sensor.
    expect(sensor.profile).toBe('temperature');
  });

  it('marks a tested product on the node detail and on the state read, for the tested profile only', async () => {
    h.fake.nodes = [
      node('5', { vendorId: 0x1534, productId: 0x1109, endpoints: [endpoint(0, [0x0028]), endpointOf(1, SMART_PLUG)] }),
    ];
    hold(SMART_PLUG.reports);
    const testedOf = (list: { key: string; tested: string }[]) =>
      list.filter((entry) => entry.tested === 'tested_by_attraccess').map((entry) => entry.key);
    const [, plug] = (await controller.getNode('5')).endpoints;
    expect(plug.profiles.length).toBeGreaterThan(1);
    expect(testedOf(plug.profiles)).toEqual(['onOff']);
    expect(testedOf(await capabilities(1))).toEqual(['onOff']);
  });

  it('serves the current values under named state keys with normalized capabilities', async () => {
    hold(SMART_PLUG.reports, CLIMATE_SENSOR.reports);
    const response = await controller.endpointState('5', '2');
    expect(response.states.map((entry) => entry.stateKey)).toEqual([
      'powerSource.batChargeLevel',
      'powerSource.batPercentRemaining',
      'powerSource.batReplacementNeeded',
      'relativeHumidityMeasurement.maxMeasuredValue',
      'relativeHumidityMeasurement.measuredValue',
      'relativeHumidityMeasurement.minMeasuredValue',
      'temperatureMeasurement.maxMeasuredValue',
      'temperatureMeasurement.measuredValue',
      'temperatureMeasurement.minMeasuredValue',
    ]);
    expect(response.capabilities.map((capability) => capability.key)).toEqual([
      'humidity',
      'temperature',
      'battery',
      'health',
    ]);
    expect(response.capabilities[2].values[0]).toMatchObject({
      key: 'percent',
      value: 75.5,
      unit: '%',
      quality: 'good',
      raw: { clusterId: 0x002f, attributeId: 0x000c, value: 151 },
    });
  });

  it('takes freshness from the health of the node', async () => {
    hold([], CLIMATE_SENSOR.reports);
    const temperature = async () => (await capabilities(2)).find((entry) => entry.key === 'temperature')?.values[0];
    expect(await temperature()).toMatchObject({ freshness: 'fresh' });
    h.fake.health.set('5', health('5', { state: 'stale' }));
    expect(await temperature()).toMatchObject({ freshness: 'stale' });
    h.fake.health.set('5', health('5', { state: 'sleeping' }));
    expect(await temperature()).toMatchObject({ freshness: 'fresh' });
    expect((await capabilities(2)).at(-1)?.values[0]).toMatchObject({ key: 'state', value: 'sleeping' });
  });

  const energy = (value: number | string, startTimestamp?: number) => ({
    clusterId: 0x0091,
    attributeId: 0x0001,
    value: { energy: value, ...(startTimestamp === undefined ? {} : { startTimestamp }) },
  });
  /** A live report: the plugin remembers it (in memory) and the sidecar holds it. */
  const report = (entry: ReturnType<typeof energy>, ms: number) => {
    hold([entry]);
    h.observed.observe({
      fabricId: '4242',
      nodeId: '5',
      endpointId: 1,
      ...entry,
      value: entry.value as DeviceStatePayload['value'],
      observedAt: at(ms),
      source: 'subscription_report',
    });
  };
  const imported = async () => valueOf(await capabilities(1), 'electricalEnergy', 'importedCumulative');

  it('records a reset of a cumulative energy counter with the value before it, and never a negative value', async () => {
    report(energy(12_345_000, 100), 0);
    report(energy(12_500_000, 100), 1_000);
    expect(await imported()).toMatchObject({ value: 12.5, counterEvent: null });
    report(energy(2_000, 200), 2_000);
    expect(await imported()).toMatchObject({
      value: 0.002,
      kind: 'cumulative',
      counterEvent: { kind: 'reset', previousValue: 12.5, at: at(2_000) },
    });
    report(energy(3_000, 200), 3_000);
    expect(await imported()).toMatchObject({ value: 0.003, counterEvent: { kind: 'reset' } });
  });

  it('calls a counter that falls without a start a reset, and one that falls from near 2^62 a wrap', async () => {
    report(energy(5_000_000), 0);
    report(energy(1_000), 1_000);
    expect(await imported()).toMatchObject({ value: 0.001, counterEvent: { kind: 'reset', previousValue: 5 } });
    // 2^62 - 1000 mWh arrives as a decimal string (beyond 2^53).
    report(energy((2n ** 62n - 1_000n).toString()), 2_000);
    report(energy(7_000), 3_000);
    const wrapped = await imported();
    expect(wrapped).toMatchObject({ value: 0.007, counterEvent: { kind: 'wrap', at: at(3_000) } });
    expect(wrapped?.counterEvent?.previousValue).toBeCloseTo(4_611_686_018_427.387, 2);
  });

  it('degrades only the malformed values', async () => {
    const plugClusters = new Set([0x0006, 0x0091]);
    hold(
      MALFORMED_DEVICE.reports.filter((entry) => plugClusters.has(entry.clusterId)),
      MALFORMED_DEVICE.reports.filter((entry) => !plugClusters.has(entry.clusterId)),
    );
    const sensor = await capabilities(2);
    expect(valueOf(sensor, 'temperature', 'temperature')).toMatchObject({ value: null, unknownReason: 'malformed' });
    expect(valueOf(sensor, 'humidity', 'humidity')).toMatchObject({ value: null, unknownReason: 'out_of_range' });
    expect(valueOf(sensor, 'battery', 'percent')).toMatchObject({ value: null, unknownReason: 'null_from_device' });
    expect(valueOf(sensor, 'battery', 'replacementNeeded')).toMatchObject({ value: false, unknownReason: null });
    const plug = await capabilities(1);
    expect(plug.find((entry) => entry.key === 'onOff')).toMatchObject({ support: 'supported' });
    expect(valueOf(plug, 'onOff', 'on')).toMatchObject({ value: true });
    expect(valueOf(plug, 'electricalEnergy', 'importedCumulative')).toMatchObject({
      value: null,
      unknownReason: 'malformed',
      counterEvent: null,
    });
  });

  it('serves the catalogue metadata', () => {
    const { profiles } = controller.profileCatalogue();
    expect(profiles.map((profile) => profile.key)).toContain('electricalEnergy');
    expect(profiles.filter((profile) => profile.safetyClass !== 'non_safety').map((profile) => profile.key)).toEqual([
      'doorLock',
    ]);
    // The tested products ship with the catalogue; a profile without any has an empty list.
    expect(profiles.every((profile) => Array.isArray(profile.testedByAttraccess))).toBe(true);
    expect(profiles.find((profile) => profile.key === 'onOff')?.testedByAttraccess).toContainEqual({
      vendorId: 0x1534,
      productId: 0x1109,
    });
  });
});
