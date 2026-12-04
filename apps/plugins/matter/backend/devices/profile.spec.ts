import { CLUSTER } from '../../shared/profiles';
import { deriveCapabilities, deriveProfile, stateKeyFor, type ClusterInput } from './profile';

const server = (clusterId: number, featureMap: number | null = null): ClusterInput => ({
  clusterId,
  role: 'server',
  featureMap,
});

describe('capability profile mapping', () => {
  it('maps every minimum capability from its server cluster', () => {
    for (const [capability, clusterId] of Object.entries(CLUSTER)) {
      expect(deriveCapabilities([server(clusterId)])).toEqual([
        { capability, sourceClusterId: clusterId, details: { featureMap: null, features: [] } },
      ]);
    }
  });

  it('ignores client clusters and unknown clusters but keeps the known ones in stable order', () => {
    const result = deriveCapabilities([
      { clusterId: 0x0006, role: 'client', featureMap: null },
      server(0xfff1_0001),
      server(0x0008),
      server(0x0006),
    ]);
    expect(result.map((entry) => entry.capability)).toEqual(['levelControl', 'onOff']);
    expect(deriveCapabilities([server(0x0008), server(0x0006)])).toEqual(result);
  });

  it('reports feature flags', () => {
    expect(deriveCapabilities([server(0x0008, 0b011)])[0].details).toEqual({
      featureMap: 3,
      features: ['onOff', 'lighting'],
    });
  });

  it('picks exactly one primary profile in catalogue precedence', () => {
    const profile = (...ids: number[]) => deriveProfile(ids.map((id) => server(id)));
    expect(profile(0x0006)).toBe('onOff');
    expect(profile(0x0006, 0x0008)).toBe('dimmable');
    expect(profile(0x0045)).toBe('contact');
    expect(profile(0x0406)).toBe('occupancy');
    // Without a device type, catalogue order (key order inside a group); the device type decides otherwise.
    expect(profile(0x0402, 0x0405)).toBe('humidity');
    const climate = [server(0x0402), server(0x0405)];
    expect(deriveProfile(climate, [0x0302])).toBe('temperature');
    expect(deriveProfile(climate, [0x0302, 0x0307])).toBe('temperature');
    expect(deriveProfile(climate, [0x0307, 0x0302])).toBe('humidity');
    // Groups still come first: a plug's actuator beats its temperature sensor whatever the device types.
    expect(deriveProfile([server(0x0006), server(0x0402)], [0x0302, 0x010a])).toBe('onOff');
    expect(profile(0x0101, 0x0006)).toBe('lock');
    expect(profile(0x0090)).toBe('electricalPower');
    expect(profile(0x0090, 0x0091)).toBe('electricalEnergy');
    expect(profile(0x0006, 0x0090, 0x0402)).toBe('onOff');
    expect(deriveProfile([server(0x002f, 0b10)])).toBe('battery');
    // Reachability and health describe the node: never an endpoint's primary profile.
    expect(profile(0x0028)).toBe('generic');
    expect(profile(0xfff1_0001)).toBe('generic');
    expect(deriveProfile([], [0x000e])).toBe('bridge_aggregator');
  });

  it('builds state keys and leaves unmapped clusters out', () => {
    expect(stateKeyFor(0x0006, 0)).toBe('onOff.onOff');
    expect(stateKeyFor(0x0006, 0x4001)).toBe('onOff.attr16385');
    expect(stateKeyFor(0xfff1_0001, 0)).toBeNull();
  });

  it('maps the clusters the standard profiles read to named state keys (ATT-1009)', () => {
    expect(stateKeyFor(0x0402, 0)).toBe('temperatureMeasurement.measuredValue');
    expect(stateKeyFor(0x0405, 0)).toBe('relativeHumidityMeasurement.measuredValue');
    expect(stateKeyFor(0x002f, 0x000c)).toBe('powerSource.batPercentRemaining');
    expect(stateKeyFor(0x002f, 0x000e)).toBe('powerSource.batChargeLevel');
    expect(stateKeyFor(0x0090, 0x0004)).toBe('electricalPowerMeasurement.voltage');
    expect(stateKeyFor(0x0091, 0x0002)).toBe('electricalEnergyMeasurement.cumulativeEnergyExported');
    expect(stateKeyFor(0x0028, 0x0011)).toBe('basicInformation.reachable');
    expect(stateKeyFor(0x0039, 0x0011)).toBe('bridgedDeviceBasicInformation.reachable');
  });
});
