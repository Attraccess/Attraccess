import { CustomDeviceDefinitionSchema, type CustomDeviceDefinitionInput } from '@attraccess/application-models';
import { descriptionOf } from './description';

const http: CustomDeviceDefinitionInput = {
  connections: [{ id: 'web', kind: 'http', baseUrl: 'http://10.0.0.5' }],
  actions: [
    { key: 'open', name: 'Open', request: { kind: 'http', connectionId: 'web', path: '/open' } },
    { key: 'close', name: 'Close', request: { kind: 'http', connectionId: 'web', path: '/close' } },
  ],
};

const mqtt: CustomDeviceDefinitionInput = {
  connections: [{ id: 'broker', kind: 'mqtt', serverId: 1 }],
  actions: [
    {
      key: 'open',
      name: 'Open',
      request: { kind: 'mqtt', connectionId: 'broker', topic: 'door/set', payload: 'OPEN' },
    },
    {
      key: 'close',
      name: 'Close',
      request: { kind: 'mqtt', connectionId: 'broker', topic: 'door/set', payload: 'SHUT' },
    },
  ],
};

const actionsOf = (definition: CustomDeviceDefinitionInput, type: 'lock' | 'plug') =>
  descriptionOf({ id: 'a', name: 'Door', definition: CustomDeviceDefinitionSchema.parse({ ...definition, type }) })
    .parts[0].actions;

describe('the description of an HTTP or MQTT device', () => {
  it.each([
    ['HTTP', http],
    ['MQTT', mqtt],
  ])('guards every action of a lock over %s, in English and German', (_kind, definition) => {
    const actions = actionsOf(definition, 'lock');
    expect(actions).toHaveLength(2);
    for (const { guard } of actions) {
      expect(guard?.text.en).toEqual(expect.stringContaining('lock'));
      expect(guard?.text.de).toEqual(expect.stringContaining('Schloss'));
    }
  });

  it.each([
    ['HTTP', http],
    ['MQTT', mqtt],
  ])('guards no action of a plug over %s', (_kind, definition) => {
    expect(actionsOf(definition, 'plug').map(({ guard }) => guard)).toEqual([undefined, undefined]);
  });
});
