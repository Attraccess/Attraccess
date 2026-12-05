// The standard profiles end to end: inventory → profiles on the node detail, reports of the newly mapped clusters →
// state keys, cumulative energy resets → counter events, and the normalized capabilities on the state read.
import type { DeviceStatePayload } from '@attraccess/matter-contract';
import { CLIMATE_SENSOR, MALFORMED_DEVICE, SMART_PLUG, type EndpointFixture } from '../profiles/conformance.test-utils';
import { createHarness, endpoint, inventory, node, type Harness } from '../testing/devices-harness.test-utils';
import { profileCatalogueData } from '../plugin-storage/v5-data';
import { MatterDevicesController } from './controller';
import { emptyHealthRow } from './history-entries';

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
  let h: Harness;
  let controller: MatterDevicesController;
  let plugRef: string;
  let sensorRef: string;

  beforeEach(async () => {
    h = await createHarness();
    controller = new MatterDevicesController(h.lifecycle, h.reconciliation, h.state);
    await h.reconcile(
      inventory('1', [
        node('5', {
          vendorId: 0xfff1,
          productId: 0x8001,
          endpoints: [endpoint(0, [0x0028]), endpointOf(1, SMART_PLUG), endpointOf(2, CLIMATE_SENSOR)],
        }),
      ]),
    );
    plugRef = (await h.one('endpoints', { endpointId: 1 })).id;
    sensorRef = (await h.one('endpoints', { endpointId: 2 })).id;
  });
  afterEach(() => h.close());

  const report = (endpointId: number, entry: { clusterId: number; attributeId: number; value: unknown }, ms = 0) =>
    ({
      nodeId: '5',
      endpointId,
      clusterId: entry.clusterId,
      attributeId: entry.attributeId,
      value: entry.value as DeviceStatePayload['value'],
      observedAt: at(ms),
      source: 'subscription_report',
    }) satisfies DeviceStatePayload;

  it('lists every matched profile and the primary profile on the node detail', async () => {
    const nodeRef = (await h.one('endpoints', { id: plugRef })).nodeRef;
    const detail = await controller.getNode(nodeRef);
    const [root, plug, sensor] = detail.endpoints;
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
      // The node is not claimed yet: commands are described but not available.
      commands: [
        { id: 'on', available: false, reason: 'not_claimed' },
        { id: 'off', available: false, reason: 'not_claimed' },
        { id: 'toggle', available: false, reason: 'not_claimed' },
      ],
    });
    // A Temperature Sensor (listed first) with humidity is a temperature sensor.
    expect(sensor.profile).toBe('temperature');
  });

  it('stores reports of the newly mapped clusters under named state keys, none counted as unmapped', async () => {
    await h.state.ingest(
      [
        ...SMART_PLUG.reports.map((entry) => report(1, entry)),
        ...CLIMATE_SENSOR.reports.map((entry) => report(2, entry)),
      ]
        .concat([report(0, { clusterId: 0x0028, attributeId: 0x0011, value: true })])
        .map((payload) => ({ type: 'device.state' as const, payload })),
      at(0),
    );
    expect(h.state.stats.unmappedCluster).toBe(0);
    expect(h.state.stats.applied).toBe(SMART_PLUG.reports.length + CLIMATE_SENSOR.reports.length + 1);
    const keys = (await h.tables.endpointState.find({ where: { endpointRef: sensorRef } })).map((row) => row.stateKey);
    expect(keys.sort()).toEqual([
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
  });

  it('adds normalized capabilities to the state read and leaves the states array as it was', async () => {
    await h.state.ingest(
      CLIMATE_SENSOR.reports.map((entry) => ({ type: 'device.state' as const, payload: report(2, entry) })),
      at(0),
    );
    const response = await controller.endpointState(sensorRef);
    expect(response.states).toEqual(await h.state.read(sensorRef));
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
      observedAt: at(0),
      raw: { clusterId: 0x002f, attributeId: 0x000c, value: 151, source: 'subscription_report' },
    });
  });

  it('flags values stale through the freshness rules, and keeps them fresh while a sleeping node is in its window', async () => {
    await h.state.ingestReport(report(2, { clusterId: 0x0402, attributeId: 0, value: 2_140 }), at(0));
    const temperature = async (ms: number) =>
      (await h.state.readCapabilities(sensorRef, T0 + ms)).capabilities.find((entry) => entry.key === 'temperature')
        ?.values[0];
    expect(await temperature(1_000)).toMatchObject({ value: 21.4, freshness: 'fresh' });
    expect(await temperature(700_000)).toMatchObject({ value: 21.4, freshness: 'stale' });
    const nodeRef = (await h.one('endpoints', { id: sensorRef })).nodeRef;
    await h.tables.nodeHealth.upsert(
      {
        ...emptyHealthRow(nodeRef, at(0)),
        healthState: 'sleeping',
        connectionState: 'disconnected',
        intermittent: true,
        icd: JSON.stringify({ operatingMode: 'lit', idleModeDurationSec: 3600, checkInRegistered: true }),
        lastContactAt: at(0),
      },
      { conflictOn: ['nodeRef'] },
    );
    expect(await temperature(700_000)).toMatchObject({ freshness: 'fresh' });
    const health = (await h.state.readCapabilities(sensorRef, T0 + 700_000)).capabilities.at(-1);
    expect(health?.values[0]).toMatchObject({ key: 'state', value: 'sleeping' });
  });

  it('records a reset of a cumulative energy counter with the value before it, and never a negative value', async () => {
    const energy = (value: number, startTimestamp: number) => ({
      clusterId: 0x0091,
      attributeId: 0x0001,
      value: { energy: value, startTimestamp },
    });
    await h.state.ingestReport(report(1, energy(12_345_000, 100), 0), at(0));
    await h.state.ingestReport(report(1, energy(12_500_000, 100), 1_000), at(1_000));
    const read = async () =>
      (await h.state.readCapabilities(plugRef, T0 + 2_000)).capabilities.find(
        (entry) => entry.key === 'electricalEnergy',
      )?.values[0];
    expect(await read()).toMatchObject({ value: 12.5, counterEvent: null });
    await h.state.ingestReport(report(1, energy(2_000, 200), 2_000), at(2_000));
    expect(await read()).toMatchObject({
      value: 0.002,
      kind: 'cumulative',
      counterEvent: { kind: 'reset', previousValue: 12.5, at: at(2_000) },
    });
    // The event stays until the next one: later increases keep it.
    await h.state.ingestReport(report(1, energy(3_000, 200), 3_000), at(3_000));
    expect(await read()).toMatchObject({ value: 0.003, counterEvent: { kind: 'reset' } });
  });

  it('stores malformed reports for diagnostics without throwing, and degrades only their own values', async () => {
    // The plug's clusters on endpoint 1, the sensor's on endpoint 2.
    const plugClusters = new Set([0x0006, 0x0091]);
    await expect(
      h.state.ingest(
        MALFORMED_DEVICE.reports.map((entry) => ({
          type: 'device.state' as const,
          payload: report(plugClusters.has(entry.clusterId) ? 1 : 2, entry),
        })),
        at(0),
      ),
    ).resolves.not.toThrow();
    expect(h.state.stats.applied).toBe(MALFORMED_DEVICE.reports.length);
    const stored = await h.one('endpointState', {
      endpointRef: sensorRef,
      stateKey: 'temperatureMeasurement.measuredValue',
    });
    expect(JSON.parse(stored.reportedValue as string)).toBe('hot');

    const capabilities = async (ref: string) => (await h.state.readCapabilities(ref, T0 + 1_000)).capabilities;
    const valueOf = (list: Awaited<ReturnType<typeof capabilities>>, profile: string, key: string) =>
      list.find((entry) => entry.key === profile)?.values.find((value) => value.key === key);
    const sensor = await capabilities(sensorRef);
    expect(valueOf(sensor, 'temperature', 'temperature')).toMatchObject({ value: null, unknownReason: 'malformed' });
    expect(valueOf(sensor, 'humidity', 'humidity')).toMatchObject({ value: null, unknownReason: 'out_of_range' });
    expect(valueOf(sensor, 'battery', 'percent')).toMatchObject({ value: null, unknownReason: 'null_from_device' });
    expect(valueOf(sensor, 'battery', 'replacementNeeded')).toMatchObject({ value: false, unknownReason: null });
    const plug = await capabilities(plugRef);
    expect(plug.find((entry) => entry.key === 'onOff')).toMatchObject({ support: 'supported' });
    expect(valueOf(plug, 'onOff', 'on')).toMatchObject({ value: true });
    expect(valueOf(plug, 'electricalEnergy', 'importedCumulative')).toMatchObject({
      value: null,
      unknownReason: 'malformed',
      counterEvent: null,
    });

    // A valid counter after the malformed one is no reset.
    await h.state.ingestReport(
      report(1, { clusterId: 0x0091, attributeId: 0x0001, value: { energy: 1_000 } }, 1_000),
      at(1_000),
    );
    expect(valueOf(await capabilities(plugRef), 'electricalEnergy', 'importedCumulative')).toMatchObject({
      value: 0.001,
      counterEvent: null,
    });
  });

  it('calls a counter that falls without a start a reset, and one that falls from near 2^62 a wrap', async () => {
    const energy = (value: number | string) => ({ clusterId: 0x0091, attributeId: 0x0001, value: { energy: value } });
    const read = async (ms: number) =>
      (await h.state.readCapabilities(plugRef, T0 + ms)).capabilities
        .find((entry) => entry.key === 'electricalEnergy')
        ?.values.find((value) => value.key === 'importedCumulative');
    await h.state.ingestReport(report(1, energy(5_000_000), 0), at(0));
    await h.state.ingestReport(report(1, energy(1_000), 1_000), at(1_000));
    expect(await read(1_000)).toMatchObject({ value: 0.001, counterEvent: { kind: 'reset', previousValue: 5 } });

    // 2^62 - 1000 mWh arrives as a decimal string (beyond 2^53).
    const nearMax = (2n ** 62n - 1_000n).toString();
    await h.state.ingestReport(report(1, energy(nearMax), 2_000), at(2_000));
    await h.state.ingestReport(report(1, energy(7_000), 3_000), at(3_000));
    const wrapped = await read(3_000);
    expect(wrapped).toMatchObject({ value: 0.007, counterEvent: { kind: 'wrap', at: at(3_000) } });
    expect(wrapped?.counterEvent?.previousValue).toBeCloseTo(4_611_686_018_427.387, 2);
  });

  it('reads an endpoint stored with a profile key from before the catalogue as its catalogue key', async () => {
    await h.tables.endpoints.update({ id: plugRef }, { profile: 'on_off_actuator' });
    const nodeRef = (await h.one('endpoints', { id: plugRef })).nodeRef;
    expect((await controller.getNode(nodeRef)).endpoints[1].profile).toBe('onOff');
    await h.reconcile(
      inventory('1', [
        node('5', {
          vendorId: 0xfff1,
          productId: 0x8001,
          endpoints: [endpoint(0, [0x0028]), endpointOf(1, SMART_PLUG), endpointOf(2, CLIMATE_SENSOR)],
        }),
      ]),
    );
    expect((await h.one('endpoints', { id: plugRef })).profile).toBe('onOff');
  });

  it('drops the superseded unnamed state rows and rewrites legacy profile keys when storage moves to version 5', async () => {
    await h.state.ingest(
      SMART_PLUG.reports.map((entry) => ({ type: 'device.state' as const, payload: report(1, entry) })),
      at(0),
    );
    const named = await h.one('endpointState', { endpointRef: plugRef, stateKey: 'onOff.onOff' });
    // A row stored before the catalogue named Electrical Power Measurement Voltage (0x0004), and an unknown attribute.
    for (const stateKey of ['electricalPowerMeasurement.attr4', 'onOff.attr16385']) {
      await h.tables.endpointState.insert({ ...named, id: `${named.id}-${stateKey}`, stateKey });
    }
    await h.tables.endpoints.update({ id: plugRef }, { profile: 'on_off_actuator' });

    await profileCatalogueData({ tables: h.tables } as unknown as Parameters<typeof profileCatalogueData>[0]);

    const keys = (await h.tables.endpointState.find({ where: { endpointRef: plugRef } })).map((row) => row.stateKey);
    expect(keys).not.toContain('electricalPowerMeasurement.attr4');
    expect(keys).toContain('onOff.attr16385');
    expect(keys).toContain('onOff.onOff');
    expect((await h.one('endpoints', { id: plugRef })).profile).toBe('onOff');
  });

  it('serves the catalogue metadata', () => {
    const { profiles } = controller.profileCatalogue();
    expect(profiles.map((profile) => profile.key)).toContain('electricalEnergy');
    expect(profiles.every((profile) => profile.safetyClass === 'non_safety')).toBe(true);
    // The tested source ships with the catalogue; it starts empty (ATT-1014 fills it).
    expect(profiles.every((profile) => Array.isArray(profile.testedByAttraccess))).toBe(true);
  });
});
