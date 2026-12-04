import { commandAvailability } from './commands';
import { cluster } from './conformance.test-utils';
import { matchProfiles, primaryProfile, serverClusters, type EndpointClusterInput } from './matching';
import { ON_OFF_PROFILE } from '../../shared/profiles/actuators';

const keys = (clusters: EndpointClusterInput[], deviceTypeIds: number[] = []) =>
  matchProfiles({ clusters, deviceTypeIds }).map((match) => match.definition.key);

describe('profile matching', () => {
  it('matches from server clusters only, and gives every endpoint its health', () => {
    expect(keys([{ ...cluster(0x0006, [0]), role: 'client' }])).toEqual(['health']);
    expect(keys([cluster(0xfff1_0001, [0])])).toEqual(['health']);
    expect(keys([cluster(0x0006, [0]), cluster(0x0008, [0])])).toEqual(['dimmable', 'onOff', 'health']);
  });

  it('matches reachability on a bridged endpoint and on the root endpoint', () => {
    expect(keys([cluster(0x0039, [0x0011])])).toEqual(['reachability', 'health']);
    expect(keys([cluster(0x0028, [0x0001])])).toEqual(['reachability', 'health']);
    // Basic Information without the optional Reachable attribute still has reachability from node health.
    expect(matchProfiles({ clusters: [cluster(0x0028, [0x0001])], deviceTypeIds: [] })[0].support).toBe('supported');
  });

  it('needs the battery feature for the battery profile; an unknown feature map does not match', () => {
    expect(keys([cluster(0x002f, [0x000e, 0x000f], 0b0001)])).toEqual(['health']);
    expect(keys([cluster(0x002f, [0x000e, 0x000f], null)])).toEqual(['health']);
    expect(keys([cluster(0x002f, [0x000c, 0x000e, 0x000f], 0b0010)])).toEqual(['battery', 'health']);
  });

  it('does not call a freeze, leak or rain detector a contact sensor, but matches Boolean State without a device type', () => {
    expect(keys([cluster(0x0045, [0])], [0x0041])).toEqual(['health']);
    expect(keys([cluster(0x0045, [0])], [0x0043])).toEqual(['health']);
    expect(keys([cluster(0x0045, [0])], [0x0044])).toEqual(['health']);
    expect(keys([cluster(0x0045, [0])], [])).toEqual(['contact', 'health']);
  });

  it('uses device types only for the variant label', () => {
    const variant = (deviceTypeIds: number[]) =>
      matchProfiles({ clusters: [cluster(0x0006, [0])], deviceTypeIds })[0].variant?.key ?? null;
    expect(variant([0x010a])).toBe('plug');
    expect(variant([0x0100])).toBe('light');
    expect(variant([0x010f])).toBe('relay');
    // On/Off of a dimmable device type switches the same kind of load.
    expect(variant([0x0101])).toBe('light');
    expect(variant([0x010b])).toBe('plug');
    expect(variant([0x0110])).toBe('relay');
    expect(variant([0x0999])).toBeNull();
  });

  it('is unsupported when a required attribute is missing, and unsupported energy without any value', () => {
    const [onOff] = matchProfiles({ clusters: [cluster(0x0006, [0x4000])], deviceTypeIds: [] });
    expect(onOff).toMatchObject({ support: 'unsupported', missing: ['attribute:onOff.onOff'] });
    const [energy] = matchProfiles({ clusters: [cluster(0x0091, [0x0005], 0b0101)], deviceTypeIds: [] });
    expect(energy.support).toBe('unsupported');
    // An attribute list the device did not report says nothing: nothing is missing.
    expect(matchProfiles({ clusters: [cluster(0x0006, [])], deviceTypeIds: [] })[0].support).toBe('supported');
  });

  it('keeps cumulative and periodic energy apart by feature', () => {
    const [energy] = matchProfiles({ clusters: [cluster(0x0091, [1, 2, 3, 4], 0b1111)], deviceTypeIds: [] });
    expect(energy.values.map((value) => [value.definition.key, value.definition.kind])).toEqual([
      ['importedCumulative', 'cumulative'],
      ['exportedCumulative', 'cumulative'],
      ['importedPeriodic', 'periodic'],
      ['exportedPeriodic', 'periodic'],
    ]);
  });

  it('keeps the bridge and lock primary profiles from before the catalogue', () => {
    expect(primaryProfile({ clusters: [cluster(0x0006, [0])], deviceTypeIds: [0x000e] })).toBe('bridge_aggregator');
    expect(primaryProfile({ clusters: [cluster(0x0101, [0]), cluster(0x002f, [], 0b10)], deviceTypeIds: [] })).toBe(
      'lock',
    );
  });
});

describe('command availability', () => {
  const [on, off] = ON_OFF_PROFILE.commands;
  const claimed = { lifecycleState: 'claimed', healthState: 'reachable' };
  const servers = (featureMap: number, accepted: number[]) =>
    serverClusters([cluster(0x0006, [0], featureMap, accepted)]);

  it('is available when accepted, claimed and alive', () => {
    expect(commandAvailability(on, servers(0, [0, 1, 2]), claimed)).toMatchObject({
      id: 'on',
      clusterId: 0x0006,
      commandId: 1,
      available: true,
      reason: null,
    });
    expect(commandAvailability(on, servers(0, [1]), { ...claimed, healthState: 'sleeping' }).available).toBe(true);
  });

  it('names the first failing rule', () => {
    expect(commandAvailability(on, servers(0b100, [0, 1, 2]), claimed).reason).toBe('feature_missing');
    expect(commandAvailability(off, servers(0b100, [0]), claimed).reason).toBeNull();
    expect(commandAvailability(on, servers(0, [0]), claimed).reason).toBe('not_accepted');
    expect(commandAvailability(on, servers(0, [1]), { ...claimed, lifecycleState: 'unclaimed' }).reason).toBe(
      'not_claimed',
    );
    expect(commandAvailability(on, servers(0, [1]), { ...claimed, healthState: 'unreachable' }).reason).toBe(
      'unreachable',
    );
    expect(commandAvailability(on, servers(0, [1]), { ...claimed, healthState: null }).reason).toBe('unreachable');
  });

  it('is unreachable on a bridged endpoint whose bridge reports the device unreachable', () => {
    expect(commandAvailability(on, servers(0, [1]), { ...claimed, endpointReachable: false }).reason).toBe(
      'unreachable',
    );
    expect(commandAvailability(on, servers(0, [1]), { ...claimed, endpointReachable: true }).available).toBe(true);
    expect(commandAvailability(on, servers(0, [1]), { ...claimed, endpointReachable: null }).available).toBe(true);
  });
});
