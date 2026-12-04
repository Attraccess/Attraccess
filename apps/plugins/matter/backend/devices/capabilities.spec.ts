// The standard profiles end to end: inventory → profiles on the node detail, reports of the newly mapped clusters →
// state keys, cumulative energy resets → counter events, and the normalized capabilities on the state read.
import type { DeviceStatePayload } from '@attraccess/matter-contract';
import { CLIMATE_SENSOR, SMART_PLUG, type EndpointFixture } from '../profiles/conformance.test-utils';
import { createHarness, endpoint, inventory, node, type Harness } from '../testing/devices-harness.test-utils';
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
    expect(sensor.profile).toBe('humidity');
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

  it('serves the catalogue metadata', () => {
    const { profiles } = controller.profileCatalogue();
    expect(profiles.map((profile) => profile.key)).toContain('electricalEnergy');
    expect(profiles.every((profile) => profile.safetyClass === 'non_safety')).toBe(true);
    // The tested source ships with the catalogue; it starts empty (ATT-1014 fills it).
    expect(profiles.every((profile) => Array.isArray(profile.testedByAttraccess))).toBe(true);
  });
});
