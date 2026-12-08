// Conformance: each fixture endpoint goes through matching and normalization the way the state read does.
import type { CapabilityState } from '../../shared/profiles';
import { stateKeyFor } from '../devices/profile';
import { capabilityStates, type CapabilityContext, type StateEntryInput } from './capabilities';
import {
  CLIMATE_SENSOR,
  MALFORMED_DEVICE,
  PARTIAL_SENSOR,
  SMART_PLUG,
  UNKNOWN_VENDOR_DEVICE,
  type EndpointFixture,
} from './conformance.test-utils';
import { matchProfiles } from './matching';

const OBSERVED = '2026-12-04T10:00:00.000Z';

function entriesOf(fixture: EndpointFixture, freshness: StateEntryInput['freshness'] = 'fresh'): StateEntryInput[] {
  return fixture.reports.map((report) => ({
    stateKey: stateKeyFor(report.clusterId, report.attributeId) as string,
    reported: { value: report.value, observedAt: OBSERVED, source: 'subscription_report', quality: 'good' },
    freshness,
    fault: null,
    uncertainActuation: false,
  }));
}

function evaluate(fixture: EndpointFixture, context: Partial<CapabilityContext> = {}): CapabilityState[] {
  const matches = matchProfiles({ clusters: fixture.clusters, deviceTypeIds: fixture.deviceTypeIds });
  return capabilityStates(matches, entriesOf(fixture), {
    vendorId: fixture.vendorId,
    productId: fixture.productId,
    health: { state: 'reachable', since: OBSERVED },
    ...context,
  });
}

const byKey = (states: CapabilityState[], key: string) => states.find((state) => state.key === key) as CapabilityState;
const valueOf = (state: CapabilityState, key: string) => state.values.find((value) => value.key === key);

describe('standard profile conformance', () => {
  it('takes reachability from node health on a root endpoint without the optional Reachable attribute', () => {
    const root: EndpointFixture = {
      vendorId: 0xfff1,
      productId: 0x8000,
      deviceTypeIds: [0x0016],
      clusters: [
        { clusterId: 0x0028, role: 'server', featureMap: 0, attributeIds: [0x0001, 0x0002], acceptedCommandIds: [] },
      ],
      reports: [],
    };
    const reachable = (state: 'reachable' | 'unreachable' | 'unknown') =>
      valueOf(byKey(evaluate(root, { health: { state, since: OBSERVED } }), 'reachability'), 'reachable');
    expect(reachable('reachable')).toMatchObject({ value: true, unknownReason: null });
    expect(reachable('unreachable')).toMatchObject({ value: false, unknownReason: null });
    expect(reachable('unknown')).toMatchObject({ value: null, unknownReason: 'unsupported_feature' });
  });

  it('carries a faulted value on its own capability and in the health quality, leaving the others alone', () => {
    const matches = matchProfiles({ clusters: CLIMATE_SENSOR.clusters, deviceTypeIds: CLIMATE_SENSOR.deviceTypeIds });
    const fault = { code: 'read_failed', message: 'Read failed', at: OBSERVED };
    const entries = entriesOf(CLIMATE_SENSOR).map((entry) =>
      entry.stateKey === 'temperatureMeasurement.measuredValue'
        ? { ...entry, fault, reported: { ...entry.reported, quality: 'fault' as const } }
        : entry,
    );
    const states = capabilityStates(matches, entries, {
      vendorId: null,
      productId: null,
      health: { state: 'reachable', since: OBSERVED },
    });
    expect(valueOf(byKey(states, 'temperature'), 'temperature')).toMatchObject({ fault, quality: 'fault' });
    expect(valueOf(byKey(states, 'health'), 'valueQuality')).toMatchObject({ value: 'fault' });
    expect(valueOf(byKey(states, 'humidity'), 'humidity')).toMatchObject({ fault: null, quality: 'good' });
    expect(byKey(states, 'humidity').support).toBe('supported');
  });

  it('makes the commands of a bridged endpoint unavailable while its bridge reports it unreachable', () => {
    const matches = matchProfiles({ clusters: SMART_PLUG.clusters, deviceTypeIds: SMART_PLUG.deviceTypeIds });
    const unreachable: StateEntryInput = {
      ...entriesOf(SMART_PLUG)[0],
      stateKey: 'bridgedDeviceBasicInformation.reachable',
      reported: { value: false, observedAt: OBSERVED, source: 'subscription_report', quality: 'good' },
    };
    const commandsWith = (entries: StateEntryInput[]) =>
      byKey(
        capabilityStates(matches, entries, {
          vendorId: null,
          productId: null,
          health: { state: 'reachable', since: OBSERVED },
        }),
        'onOff',
      ).commands;
    expect(commandsWith(entriesOf(SMART_PLUG)).every((command) => command.available)).toBe(true);
    expect(commandsWith([...entriesOf(SMART_PLUG), unreachable])).toEqual(
      expect.arrayContaining([expect.objectContaining({ id: 'on', available: false, reason: 'unreachable' })]),
    );
  });

  it('maps every reported attribute of the fixtures to a named state key', () => {
    for (const fixture of [SMART_PLUG, CLIMATE_SENSOR, MALFORMED_DEVICE, UNKNOWN_VENDOR_DEVICE]) {
      for (const report of fixture.reports)
        expect(stateKeyFor(report.clusterId, report.attributeId)).not.toMatch(/attr\d+$/);
    }
  });

  it('gives a smart plug every profile in precedence order, with normalized values and units', () => {
    const states = evaluate(SMART_PLUG);
    expect(states.map((state) => [state.key, state.support])).toEqual([
      ['onOff', 'supported'],
      ['temperature', 'supported'],
      ['electricalEnergy', 'supported'],
      ['electricalPower', 'supported'],
      ['health', 'supported'],
    ]);
    expect(byKey(states, 'onOff')).toMatchObject({ variant: 'plug', safetyClass: 'non_safety', tested: 'not_tested' });
    expect(valueOf(byKey(states, 'onOff'), 'on')).toMatchObject({ value: true, unit: null, unknownReason: null });
    expect(valueOf(byKey(states, 'temperature'), 'temperature')).toMatchObject({
      value: 21.4,
      unit: 'Cel',
      constraints: { min: -10, max: 80, step: 0.01 },
      raw: { clusterId: 0x0402, attributeId: 0, stateKey: 'temperatureMeasurement.measuredValue', value: 2_140 },
    });
    const power = byKey(states, 'electricalPower');
    expect(power.values.map((value) => [value.key, value.value, value.unit])).toEqual([
      ['activePower', 12.5, 'W'],
      ['voltage', 230, 'V'],
      ['current', 0.054, 'A'],
    ]);
    const energy = byKey(states, 'electricalEnergy');
    expect(energy.values).toHaveLength(1);
    expect(energy.values[0]).toMatchObject({
      key: 'importedCumulative',
      value: 12.345,
      unit: 'kWh',
      kind: 'cumulative',
      counterEvent: null,
      period: { startTimestamp: 1_764_720_000, endTimestamp: 1_764_806_400, startSystime: null, endSystime: null },
    });
    // Features the device does not have are named, not counted against it.
    expect(energy.missing).toEqual([
      'feature:electricalEnergyMeasurement.exportedEnergy',
      'feature:electricalEnergyMeasurement.periodicEnergy',
    ]);
  });

  it('gives a battery climate sensor temperature, humidity and battery, each with its own values', () => {
    const states = evaluate(CLIMATE_SENSOR);
    expect(states.map((state) => state.key)).toEqual(['humidity', 'temperature', 'battery', 'health']);
    expect(states.every((state) => state.support === 'supported')).toBe(true);
    expect(valueOf(byKey(states, 'humidity'), 'humidity')).toMatchObject({ value: 45.5, unit: '%' });
    const battery = byKey(states, 'battery');
    expect(battery.values.map((value) => [value.key, value.value, value.unit])).toEqual([
      ['percent', 75.5, '%'],
      ['chargeLevel', 'ok', null],
      ['replacementNeeded', false, null],
      ['type', null, null],
      ['rechargeable', false, null],
      ['voltage', null, 'V'],
      ['lastReplaced', null, null],
    ]);
  });

  it("shows a replaceable battery's type and quantity as one value, not its parts", () => {
    const replaceable: EndpointFixture = {
      vendorId: 0xfff1,
      productId: 0x8001,
      deviceTypeIds: [0x0011],
      clusters: [
        {
          clusterId: 0x002f,
          role: 'server',
          // Battery and replaceable.
          featureMap: 0b1010,
          attributeIds: [0x000c, 0x000e, 0x000f, 0x0013, 0x0014, 0x0019],
          acceptedCommandIds: [],
        },
      ],
      reports: [
        { clusterId: 0x002f, attributeId: 0x000c, value: 150 },
        { clusterId: 0x002f, attributeId: 0x000e, value: 0 },
        { clusterId: 0x002f, attributeId: 0x000f, value: false },
        // BatCommonDesignation 2 (AA), BatQuantity 4.
        { clusterId: 0x002f, attributeId: 0x0014, value: 2 },
        { clusterId: 0x002f, attributeId: 0x0019, value: 4 },
      ],
    };
    const battery = byKey(evaluate(replaceable), 'battery');
    expect(valueOf(battery, 'type')).toMatchObject({ value: '4 × AA', unknownReason: null });
    expect(battery.values.map((value) => value.key)).not.toEqual(
      expect.arrayContaining(['replacementDescription', 'quantity', 'commonDesignation']),
    );
    expect(battery.values.filter((value) => value.labelKey === 'profiles.battery.values.type')).toHaveLength(1);
  });

  it('marks only the profiles with missing optional attributes as partial and keeps the others supported', () => {
    const states = evaluate(PARTIAL_SENSOR);
    expect(states.map((state) => [state.key, state.support])).toEqual([
      ['humidity', 'partial'],
      ['temperature', 'supported'],
      ['battery', 'partial'],
      ['health', 'supported'],
    ]);
    expect(byKey(states, 'humidity').missing).toEqual([
      'attribute:relativeHumidityMeasurement.minMeasuredValue',
      'attribute:relativeHumidityMeasurement.maxMeasuredValue',
    ]);
    const battery = byKey(states, 'battery');
    expect(battery.missing).toEqual(['attribute:powerSource.batPercentRemaining']);
    // The level is known, the percentage stays unknown: it never falls back to the level.
    expect(valueOf(battery, 'percent')).toMatchObject({ value: null, unknownReason: 'unsupported_feature' });
    expect(valueOf(battery, 'chargeLevel')).toMatchObject({ value: 'warning' });
    expect(valueOf(battery, 'replacementNeeded')).toMatchObject({ value: true });
  });

  it('turns malformed, out-of-range and null values into explicit unknowns without touching other capabilities', () => {
    const states = evaluate(MALFORMED_DEVICE);
    expect(states.map((state) => [state.key, state.support])).toEqual([
      ['onOff', 'supported'],
      ['humidity', 'supported'],
      ['temperature', 'supported'],
      ['battery', 'supported'],
      ['electricalEnergy', 'supported'],
      ['health', 'supported'],
    ]);
    expect(valueOf(byKey(states, 'onOff'), 'on')).toMatchObject({ value: true, unknownReason: null });
    expect(valueOf(byKey(states, 'temperature'), 'temperature')).toMatchObject({
      value: null,
      unknownReason: 'malformed',
      raw: { value: 'hot' },
    });
    expect(valueOf(byKey(states, 'humidity'), 'humidity')).toMatchObject({
      value: null,
      unknownReason: 'out_of_range',
    });
    const battery = byKey(states, 'battery');
    expect(valueOf(battery, 'percent')).toMatchObject({ value: null, unknownReason: 'null_from_device' });
    expect(valueOf(battery, 'chargeLevel')).toMatchObject({ value: null, unknownReason: 'out_of_range' });
    expect(valueOf(battery, 'replacementNeeded')).toMatchObject({ value: false, unknownReason: null });
    expect(byKey(states, 'electricalEnergy').values[0]).toMatchObject({ value: null, unknownReason: 'malformed' });
  });

  it('gives an unknown product without a device type the same profiles as a known one: there is no allow-list', () => {
    const states = evaluate(UNKNOWN_VENDOR_DEVICE);
    expect(states.map((state) => [state.key, state.support, state.variant])).toEqual([
      ['onOff', 'supported', null],
      ['contact', 'supported', null],
      ['health', 'supported', null],
    ]);
    const known = evaluate({ ...UNKNOWN_VENDOR_DEVICE, vendorId: 0x1349, productId: 1, deviceTypeIds: [0x010a] });
    expect(known.map((state) => [state.key, state.support])).toEqual(states.map((state) => [state.key, state.support]));
    expect(valueOf(byKey(states, 'contact'), 'closed')).toMatchObject({ value: true });
    expect(byKey(states, 'onOff').commands.every((command) => command.available)).toBe(true);
  });

  it('is deterministic: the same endpoint always gives the same result', () => {
    for (const fixture of [SMART_PLUG, CLIMATE_SENSOR, MALFORMED_DEVICE]) {
      expect(evaluate(fixture)).toEqual(evaluate({ ...fixture, clusters: [...fixture.clusters].reverse() }));
    }
  });
});
