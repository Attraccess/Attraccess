import { MqttDeviceDefinitionSchema } from '@attraccess/application-models';
import { describe, expect, it } from 'vitest';
import { addTopic, emptyDefinition, isOnServer, newKey } from './topicDefinition';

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
  it('builds a valid definition from nothing, on the server of the topic', () => {
    const first = addTopic(emptyDefinition(3), event);
    const second = addTopic(first.definition, state);
    expect(first.key).toBe('Pressed');
    expect(second.key).toBe('Power');
    expect(MqttDeviceDefinitionSchema.parse(second.definition)).toEqual(second.definition);
    expect(second.definition.serverId).toBe(3);
  });

  it('uses an event or state that is there already and changes nothing', () => {
    const { definition } = addTopic(addTopic(emptyDefinition(3), event).definition, state);
    expect(addTopic(definition, { ...event, name: 'Other' })).toEqual({ definition, key: 'Pressed' });
    const again = addTopic(definition, { ...state, name: 'Other' });
    expect(again.definition).toBe(definition);
    expect(again.key).toBe('Power');
  });

  it('adds another value of the same message', () => {
    const { definition } = addTopic(emptyDefinition(3), state);
    const volts = addTopic(definition, { ...state, path: 'V', unit: null });
    expect(volts.key).toBe('Power_2');
    expect(volts.definition.serverId).toBe(3);
  });

  it('never adds a second MQTT server to a device', () => {
    const { definition } = addTopic(emptyDefinition(3), state);
    expect(() => addTopic(definition, { ...state, serverId: 4 })).toThrow(/one MQTT server/);
  });
});

describe('isOnServer', () => {
  it('is true only for a device on this server', () => {
    const { definition } = addTopic(emptyDefinition(3), state);
    expect(isOnServer(definition, 3)).toBe(true);
    expect(isOnServer(definition, 4)).toBe(false);
    expect(isOnServer(emptyDefinition(4), 3)).toBe(false);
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
