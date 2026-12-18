import {
  HttpDeviceDefinitionSchema,
  MqttDeviceDefinitionSchema,
  type HttpDeviceDefinitionInput,
  type MqttDeviceDefinitionInput,
} from '@attraccess/application-models';
import { httpDescriptionOf } from './http-description';
import { mqttDescriptionOf } from './mqtt-description';

const http: HttpDeviceDefinitionInput = {
  connections: [{ id: 'web', baseUrl: 'http://10.0.0.5' }],
  actions: [
    { key: 'open', name: 'Open', request: { connectionId: 'web', path: '/open' } },
    { key: 'close', name: 'Close', request: { connectionId: 'web', path: '/close' } },
  ],
};

const mqtt: MqttDeviceDefinitionInput = {
  serverId: 1,
  actions: [
    { key: 'open', name: 'Open', request: { topic: 'door/set', payload: 'OPEN' } },
    { key: 'close', name: 'Close', request: { topic: 'door/set', payload: 'SHUT' } },
  ],
};

const httpActions = (type: 'lock' | 'plug') =>
  httpDescriptionOf({
    id: 'a',
    name: 'Door',
    definition: HttpDeviceDefinitionSchema.parse({ ...http, type }),
  }).parts[0].actions;
const mqttActions = (type: 'lock' | 'plug') =>
  mqttDescriptionOf({
    id: 'a',
    name: 'Door',
    definition: MqttDeviceDefinitionSchema.parse({ ...mqtt, type }),
  }).parts[0].actions;

describe('the description of an HTTP or MQTT device', () => {
  it.each([
    ['HTTP', httpActions],
    ['MQTT', mqttActions],
  ])('guards every action of a lock over %s, in English and German', (_kind, actionsOf) => {
    const actions = actionsOf('lock');
    expect(actions).toHaveLength(2);
    for (const { guard } of actions) {
      expect(guard?.text.en).toEqual(expect.stringContaining('lock'));
      expect(guard?.text.de).toEqual(expect.stringContaining('Schloss'));
    }
  });

  it.each([
    ['HTTP', httpActions],
    ['MQTT', mqttActions],
  ])('guards no action of a plug over %s', (_kind, actionsOf) => {
    expect(actionsOf('plug').map(({ guard }) => guard)).toEqual([undefined, undefined]);
  });

  it('lets an HTTP answer confirm, and only an MQTT reply, and has events for MQTT devices only', () => {
    const [open] = httpActions('plug');
    expect(open.confirms).toBe(true);
    const replying = MqttDeviceDefinitionSchema.parse({
      serverId: 1,
      events: [{ key: 'pressed', name: 'Pressed', topic: 'door/event' }],
      actions: [
        { key: 'a', name: 'A', request: { topic: 'x', reply: { topic: 'y' } } },
        { key: 'b', name: 'B', request: { topic: 'x' } },
      ],
    });
    const [part] = mqttDescriptionOf({ id: 'a', name: 'Door', definition: replying }).parts;
    expect(part.actions.map(({ confirms }) => confirms)).toEqual([true, false]);
    expect(part.events.map(({ key }) => key)).toEqual(['pressed']);
    expect(
      httpDescriptionOf({ id: 'a', name: 'Door', definition: HttpDeviceDefinitionSchema.parse(http) }).parts[0].events,
    ).toEqual([]);
  });
});
