import { describe, expect, it } from '@jest/globals';
import { deviceProviderKeyOf } from './plugin-devices-context';

describe('deviceProviderKeyOf', () => {
  it.each([
    ['shelly', 'shelly'],
    ['@attraccess/plugin-shelly', 'shelly'],
    ['@someone/plugin-shelly', '@someone/plugin-shelly'],
  ])('names the provider of %s as %s', (pluginName, key) => {
    expect(deviceProviderKeyOf(pluginName)).toBe(key);
  });
});
