import { CustomDeviceDefinitionSchema } from '@attraccess/application-models';
import { describe, expect, it } from 'vitest';
import { addTopic, EMPTY_DEFINITION, newKey } from './topicDefinition';

const event = { as: 'event', serverId: 3, topic: 'lamp/pressed', name: 'Pressed' } as const;
const state = {
  as: 'state',
  serverId: 3,
  topic: 'lamp/power',
  name: 'Power',
  path: 'W',
  type: 'number',
  unit: 'W',
} as const;

describe('addTopic', () => {
  it('builds a valid definition from nothing, with one connection for both', () => {
    const first = addTopic(EMPTY_DEFINITION, event);
    const second = addTopic(first.definition, state);
    expect(first.key).toBe('Pressed');
    expect(second.key).toBe('Power');
    expect(CustomDeviceDefinitionSchema.parse(second.definition)).toEqual(second.definition);
    expect(second.definition.connections).toEqual([{ id: 'mqtt', kind: 'mqtt', serverId: 3 }]);
  });

  it('uses an event or state that is there already and changes nothing', () => {
    const { definition } = addTopic(addTopic(EMPTY_DEFINITION, event).definition, state);
    expect(addTopic(definition, { ...event, name: 'Other' })).toEqual({ definition, key: 'Pressed' });
    const again = addTopic(definition, { ...state, name: 'Other' });
    expect(again.definition).toBe(definition);
    expect(again.key).toBe('Power');
  });

  it('adds another value of the same message and a connection for another server', () => {
    const { definition } = addTopic(EMPTY_DEFINITION, state);
    const volts = addTopic(definition, { ...state, path: 'V', unit: null });
    expect(volts.key).toBe('Power_2');
    expect(addTopic(definition, { ...state, serverId: 4 }).definition.connections.map(({ id }) => id)).toEqual([
      'mqtt',
      'mqtt_2',
    ]);
  });
});

describe('newKey', () => {
  it.each([
    ['Türsensor 1', 'Tu_rsensor_1'],
    ['1. Wert', 'Wert'],
    ['温度', 'value'],
  ])('turns %s into a key', (name, key) => {
    expect(newKey(name, [])).toBe(key);
  });
});
