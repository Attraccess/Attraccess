import {
  LEGACY_PRIMARY_PROFILES,
  PRIMARY_PROFILES,
  PROFILE_CATALOGUE,
  PROFILE_GROUPS,
  PROFILE_KEYS,
  catalogueExport,
  primaryProfileOf,
} from '../../shared/profiles';
import { normalizerFor } from './normalize';

describe('standard profile catalogue', () => {
  it('lists every profile once, group by group in the fixed order and by key inside a group', () => {
    expect(PROFILE_CATALOGUE.map((profile) => profile.key)).toEqual([
      'colorLight',
      'dimmable',
      'doorLock',
      'fan',
      'onOff',
      'valve',
      'windowCovering',
      'airQuality',
      'co2',
      'contact',
      'flow',
      'freeze',
      'humidity',
      'illuminance',
      'leak',
      'occupancy',
      'pm1',
      'pm10',
      'pm25',
      'pressure',
      'rain',
      'smokeCoAlarm',
      'temperature',
      'tvoc',
      'battery',
      'electricalEnergy',
      'electricalPower',
      'reachability',
      'health',
    ]);
    expect([...new Set(PROFILE_CATALOGUE.map((profile) => profile.group))]).toEqual([...PROFILE_GROUPS]);
    expect(PROFILE_CATALOGUE).toHaveLength(PROFILE_KEYS.length);
  });

  it('marks the door lock as physical security with its warning and every other profile as non-safety', () => {
    for (const profile of PROFILE_CATALOGUE) {
      const lock = profile.key === 'doorLock';
      expect(profile.safetyClass).toBe(lock ? 'physical_security' : 'non_safety');
      if (lock) expect(profile.warning).toBe('physicalSecurity');
    }
    const actuators = PROFILE_CATALOGUE.filter((profile) => profile.group === 'actuator');
    expect(actuators.every((profile) => profile.warning !== undefined)).toBe(true);
  });

  it('has a normalizer for every shown value and a primary value among them', () => {
    for (const profile of PROFILE_CATALOGUE) {
      const shown = profile.values.filter((value) => value.role !== 'constraint');
      expect(shown.map((value) => value.key)).toContain(profile.primaryValue);
      for (const value of shown) expect(normalizerFor(profile, value)).toBeInstanceOf(Function);
    }
  });

  it('is serializable configuration metadata for the UI and flow nodes', () => {
    expect(JSON.parse(JSON.stringify(PROFILE_CATALOGUE))).toEqual(PROFILE_CATALOGUE);
  });

  it('keeps legacy primary profile keys readable and maps unknown ones to generic', () => {
    for (const [legacy, current] of Object.entries(LEGACY_PRIMARY_PROFILES)) {
      expect(primaryProfileOf(legacy)).toBe(current);
      expect(PRIMARY_PROFILES).toContain(current);
    }
    expect(primaryProfileOf('lock')).toBe('lock');
    expect(primaryProfileOf('somethingElse')).toBe('generic');
  });

  it('exports every profile in catalogue order', () => {
    expect(catalogueExport(PROFILE_CATALOGUE).map((profile) => profile.key)).toEqual(
      PROFILE_CATALOGUE.map((profile) => profile.key),
    );
  });

  it('describes the availability rules of every command in the order they are checked', () => {
    const onOff = catalogueExport(PROFILE_CATALOGUE).find((profile) => profile.key === 'onOff');
    expect(onOff?.commands[0].availabilityRules.map((entry) => entry.reason)).toEqual([
      'feature_missing',
      'not_accepted',
      'faulted',
      'unreachable',
      'unreachable',
    ]);
  });
});
