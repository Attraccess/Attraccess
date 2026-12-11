import { PROFILE_CLUSTERS, isProfileAttribute } from './profile-attributes';

describe('forwarded profile attributes', () => {
  it('forwards every attribute of the clusters the standard profiles read', () => {
    for (const clusterId of [0x0006, 0x0008, 0x0045, 0x0406, 0x0402, 0x0405, 0x0101, 0x002f, 0x0090, 0x0091]) {
      expect(PROFILE_CLUSTERS.get(clusterId)).toBe('all');
      expect(isProfileAttribute(clusterId, 0x0000)).toBe(true);
    }
    // Power Source battery attributes, power and energy measurements (ATT-1009).
    for (const attributeId of [0x000c, 0x000e, 0x000f]) expect(isProfileAttribute(0x002f, attributeId)).toBe(true);
    for (const attributeId of [0x0004, 0x0005, 0x0008]) expect(isProfileAttribute(0x0090, attributeId)).toBe(true);
    for (const attributeId of [0x0001, 0x0002, 0x0003, 0x0004])
      expect(isProfileAttribute(0x0091, attributeId)).toBe(true);
  });

  it('forwards every attribute of the coverings, lights, valves, fans, alarms and sensors (ATT-1548)', () => {
    const clusters = [
      0x0102, 0x0300, 0x0081, 0x0202, 0x005c, 0x005b, 0x040d, 0x042a, 0x042c, 0x042d, 0x042e, 0x0400, 0x0403, 0x0404,
    ];
    for (const clusterId of clusters) {
      expect(PROFILE_CLUSTERS.get(clusterId)).toBe('all');
      expect(isProfileAttribute(clusterId, 0x0000)).toBe(true);
    }
  });

  it('forwards only Reachable of Basic Information and Bridged Device Basic Information', () => {
    for (const clusterId of [0x0028, 0x0039]) {
      expect(isProfileAttribute(clusterId, 0x0011)).toBe(true);
      expect(isProfileAttribute(clusterId, 0x0001)).toBe(false);
    }
  });

  it('never forwards global attributes or clusters outside the profiles', () => {
    expect(isProfileAttribute(0x0006, 0xfffd)).toBe(false);
    expect(isProfileAttribute(0x0006, 0xfff8)).toBe(false);
    expect(isProfileAttribute(0x0003, 0x0000)).toBe(false);
    expect(isProfileAttribute(0xfff1_0001, 0x0000)).toBe(false);
  });
});
