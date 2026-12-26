import {
  HttpDeviceDefinitionSchema,
  MqttDeviceDefinitionSchema,
  type HttpDeviceDefinitionInput,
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

const httpActions = () =>
  httpDescriptionOf({ id: 'a', name: 'Door', definition: HttpDeviceDefinitionSchema.parse(http) }).parts[0].actions;

describe('the description of an HTTP or MQTT device', () => {
  it('lets an HTTP answer confirm, and only an MQTT reply, and has events for MQTT devices only', () => {
    const [open] = httpActions();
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
