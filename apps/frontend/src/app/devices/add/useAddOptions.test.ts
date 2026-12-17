import { expect, it } from 'vitest';
import { groupAddOptions, matchesAddOption, type AddOptionEntry } from './useAddOptions';

const entry = (provider: string, providerName: string, key: string, title: string, keywords?: string[]) =>
  ({
    provider,
    providerName,
    option: { key, title, description: `About ${title}`, icon: null, keywords, render: () => null },
    owner: {},
  }) as unknown as AddOptionEntry;

const entries = [
  entry('shelly', 'Shelly', 'find', 'Find Shelly devices', ['gen2']),
  entry('shelly', 'Shelly', 'ble', 'Add a Bluetooth sensor'),
  entry('wago', 'WAGO', 'claim', 'Claim a controller'),
];

it('finds an option by every word, in any field', () => {
  expect(matchesAddOption(entries[0], 'shelly gen2')).toBe(true);
  expect(matchesAddOption(entries[1], 'bluetooth')).toBe(true);
  expect(matchesAddOption(entries[2], 'wago controller')).toBe(true);
  expect(matchesAddOption(entries[2], 'wago bluetooth')).toBe(false);
  expect(matchesAddOption(entries[2], '   ')).toBe(true);
});

it('groups by provider in order of first appearance', () => {
  const groups = groupAddOptions(entries);
  expect(groups.map(({ provider, entries: inside }) => [provider, inside.length])).toEqual([
    ['shelly', 2],
    ['wago', 1],
  ]);
});
