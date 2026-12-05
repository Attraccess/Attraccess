import { describe, expect, it } from 'vitest';
import en from '../en.json';
import {
  DEVICE_TYPE_LABELS,
  endpointTypeKey,
  isNamingRelevant,
  isUtilityEndpoint,
  showsProfileChip,
  utilityExplanationKey,
} from './endpointType';

const types = (...ids: number[]) => ids.map((deviceTypeId) => ({ deviceTypeId }));
const lookup = (key: string): unknown =>
  key.split('.').reduce<unknown>((node, part) => (node as Record<string, unknown> | undefined)?.[part], en);

describe('endpointTypeKey', () => {
  it.each([
    [types(0x010a), 'deviceType.socket'],
    [types(0x000a), 'deviceType.doorLock'],
    [types(0x0100), 'deviceType.light'],
    [types(0x0015), 'deviceType.contactSensor'],
    // The part's own job wins over the bridge or root type next to it.
    [types(0x0013, 0x010a), 'deviceType.socket'],
    [types(0x0016, 0x010b), 'deviceType.dimmableSocket'],
  ])('maps %j to %s', (deviceTypes, key) => {
    expect(endpointTypeKey({ deviceTypes, profile: 'generic' })).toBe(key);
  });

  it('falls back to the profile, then a utility type, then the honest unknown label', () => {
    expect(endpointTypeKey({ deviceTypes: types(0xfff1), profile: 'lock' })).toBe('profile.lock');
    expect(endpointTypeKey({ deviceTypes: types(0x0013), profile: 'onOff' })).toBe('profile.onOff');
    expect(endpointTypeKey({ deviceTypes: types(0x0016), profile: 'generic' })).toBe('deviceType.root');
    expect(endpointTypeKey({ deviceTypes: types(0xfff1), profile: 'generic' })).toBe('deviceType.unknown');
    expect(endpointTypeKey({})).toBe('deviceType.unknown');
    expect(endpointTypeKey({ deviceTypes: null, profile: null })).toBe('deviceType.unknown');
  });

  it('names a utility part by its utility type, the root first, whatever its profile or type order', () => {
    expect(endpointTypeKey({ deviceTypes: types(0x0016), profile: 'battery' })).toBe('deviceType.root');
    expect(endpointTypeKey({ deviceTypes: types(0x0011, 0x0016), profile: 'generic' })).toBe('deviceType.root');
    expect(endpointTypeKey({ deviceTypes: types(0x0012, 0x0016), profile: 'generic' })).toBe('deviceType.root');
    expect(endpointTypeKey({ deviceTypes: types(0x0011), profile: 'battery' })).toBe('deviceType.powerSource');
    expect(endpointTypeKey({ deviceTypes: types(0x0011, 0x0012), profile: 'generic' })).toBe(
      'deviceType.softwareUpdates',
    );
  });

  it('has an English text for every label', () => {
    for (const label of new Set(Object.values(DEVICE_TYPE_LABELS)))
      expect(lookup(`deviceType.${label}`)).toBeTypeOf('string');
  });
});

describe('isNamingRelevant', () => {
  it.each([
    [types(0x0016), false],
    [types(0x000e), false],
    [types(0x0012), false],
    [types(0x0014), false],
    [types(0x0011), false],
    [types(0x0016, 0x0011), false],
    [types(0x0011, 0x010a), true],
    [types(0x0016, 0x010a), true],
    [types(0x010a), true],
    [types(0xfff1), true],
    [[], true],
  ])('%j → %s', (deviceTypes, relevant) => {
    expect(isNamingRelevant({ deviceTypes })).toBe(relevant);
    expect(isUtilityEndpoint({ deviceTypes })).toBe(!relevant);
  });

  it('offers a part of unknown type from an older backend', () => {
    expect(isNamingRelevant({})).toBe(true);
  });
});

describe('utilityExplanationKey', () => {
  it.each([
    [types(0x0016), 'deviceType.explain.root'],
    [types(0x0011, 0x0016), 'deviceType.explain.root'],
    [types(0x0012, 0x0016), 'deviceType.explain.root'],
    [types(0x000e), 'deviceType.explain.bridge'],
    [types(0x0011), 'deviceType.explain.powerSource'],
    [types(0x0012), 'deviceType.explain.softwareUpdates'],
    [types(0x010a), null],
  ])('%j → %s', (deviceTypes, key) => {
    expect(utilityExplanationKey({ deviceTypes })).toBe(key);
    if (key) expect(lookup(key)).toBeTypeOf('string');
  });
});

describe('showsProfileChip', () => {
  it.each([
    [types(0x010a), 'onOff', true],
    [types(0x0100), 'onOff', true],
    [types(0x010f), 'onOff', false],
    [types(0x010a), 'generic', false],
    [types(0x000a), 'lock', false],
    [types(0x0015), 'contact', false],
    [types(0x0015), 'contact_sensor', false],
    [types(0x0107), 'occupancy', false],
    [types(0x0101), 'dimmable', false],
    [types(0x0510), 'electricalEnergy', false],
    [types(0x000e), 'bridge_aggregator', false],
    [types(0x0011), 'battery', false],
    // The label already is the profile.
    [types(0xfff1), 'lock', false],
    [[], null, false],
  ])('%j with %s → %s', (deviceTypes, profile, shown) => {
    expect(showsProfileChip({ deviceTypes, profile })).toBe(shown);
  });
});
