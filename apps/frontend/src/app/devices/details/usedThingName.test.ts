import type { DevicePartDto } from '@attraccess/react-query-client';
import { describe, expect, it } from 'vitest';
import { usedThingName } from './usedThingName';

const name = (en: string) => ({ en, de: `${en} (de)` });
const part = (key: string, partName: string) =>
  ({
    key,
    name: name(partName),
    states: [{ key: 'power', name: name('Power') }],
    events: [],
    actions: [],
  }) as unknown as DevicePartDto;
const parts = [part('switch:0', 'Switch 0'), part('switch:1', 'Switch 1'), part('main', 'Device'), part('p', 'Power')];
const power = (...keys: string[]) => ({ parts: keys, state: 'power', event: null, action: null });

describe('usedThingName', () => {
  it('names the part, except where it says nothing more', () => {
    expect(usedThingName(power('switch:1'), parts, 'en')).toBe('Switch 1: Power');
    expect(usedThingName(power('switch:0', 'switch:1'), parts, 'de')).toBe('Switch 0 (de) + Switch 1 (de): Power (de)');
    expect(usedThingName(power('main'), parts, 'en')).toBe('Power');
    expect(usedThingName(power('p'), parts, 'en')).toBe('Power');
  });

  it('falls back to the key, and to nothing', () => {
    expect(usedThingName(power('gone'), parts, 'en')).toBe('power');
    expect(usedThingName({ parts: [], state: null, event: null, action: null }, parts, 'en')).toBeNull();
  });
});
