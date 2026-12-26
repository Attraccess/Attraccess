import type { DevicePartDto, UsedByFlowsDto } from '@attraccess/react-query-client';
import { describe, expect, it } from 'vitest';
import { matchesOf, matchOptions, NO_MATCH } from './matchOptions';

const text = (en: string) => ({ en, de: `${en} de` });
const part = (key: string, more: object = {}) =>
  ({ key, name: text(key), states: [], events: [], actions: [], ...more }) as unknown as DevicePartDto;
const level = (key: string) => [{ key, name: text(key), type: 'number' }];

const zigbee = part('main', {
  states: [{ key: 'power', name: text('Power'), type: 'number', unit: 'W' }],
  actions: [{ key: 'brightness', name: text('Brightness'), arguments: level('brightness') }],
  events: [
    {
      key: 'action',
      name: text('Action'),
      filters: [{ key: 'action', name: text('Kind'), options: [{ value: 'double', name: text('double') }] }],
    },
  ],
});
const mqtt = [part('main', { actions: [{ key: 'dim', name: text('Dim'), arguments: level('level') }] })];
const used = (kind: UsedByFlowsDto['kind'], key: string, suggestion?: object) =>
  ({ kind, key, name: text(key), suggestion }) as UsedByFlowsDto;

describe('what can stand for something of an MQTT device', () => {
  it('offers values with their unit and every kind of an event', () => {
    expect(matchOptions('states', [zigbee], 'en').map(({ label }) => label)).toEqual(['Power · W']);
    expect(matchOptions('events', [zigbee], 'en').map(({ label }) => label)).toEqual(['Action', 'Action: double']);
  });

  it('names the part where there are several', () => {
    const channels = [part('l1', { actions: [{ key: 'on', name: text('On') }] }), part('l2')];
    expect(matchOptions('actions', channels, 'de')[0]?.label).toBe('l1 de · On de');
  });

  it('takes the suggestion unless somebody chose, and renames the one setting of an action', () => {
    const rows = [
      used('events', 'twice', { part: 'main', key: 'action', filters: { action: 'double' } }),
      used('actions', 'dim'),
      used('states', 'watts'),
    ];
    const chosen = { 'actions dim': matchOptions('actions', [zigbee], 'en')[0]?.id as string };
    expect(matchesOf(rows, chosen, mqtt, [zigbee], 'en')).toEqual({
      events: { twice: { part: 'main', key: 'action', filters: { action: 'double' } } },
      actions: { dim: { part: 'main', key: 'brightness', arguments: { level: 'brightness' } } },
      // Nothing stands for it: the server must not take what happens to have the same key.
      states: { watts: null },
    });
  });

  it('prefers what somebody chose to the suggestion, also when that is nothing', () => {
    const rows = [used('events', 'twice', { part: 'main', key: 'action', filters: { action: 'double' } })];
    const any = matchOptions('events', [zigbee], 'en')[0]?.id as string;
    expect(matchesOf(rows, { 'events twice': any }, mqtt, [zigbee], 'en')).toEqual({
      events: { twice: { part: 'main', key: 'action' } },
    });
    expect(matchesOf(rows, { 'events twice': NO_MATCH }, mqtt, [zigbee], 'en')).toEqual({ events: { twice: null } });
  });

  it('keeps the setting names of a suggestion', () => {
    const rows = [used('actions', 'dim', { part: 'main', key: 'brightness', arguments: { a: 'b' } })];
    expect(matchesOf(rows, {}, mqtt, [zigbee], 'en').actions?.['dim']?.arguments).toEqual({ a: 'b' });
  });
});
