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

  describe('what stays after an action', () => {
    type Action = NonNullable<HttpDeviceDefinitionInput['actions']>[number];
    const described = (actions: Partial<Action>[], states: HttpDeviceDefinitionInput['states'] = []) => {
      const definition = HttpDeviceDefinitionSchema.parse({
        ...http,
        states,
        actions: actions.map((action) => ({ name: 'X', request: { connectionId: 'web', path: '/x' }, ...action })),
      });
      // As it was stored before the setting existed.
      for (const action of definition.actions) if (action.sets.length === 0) Reflect.deleteProperty(action, 'sets');
      const [part] = httpDescriptionOf({ id: 'a', name: 'Saw', definition }).parts;
      return Object.fromEntries(part.actions.map(({ key, sets }) => [key, sets]));
    };
    const mode = { key: 'on', name: 'Mode', type: 'text' as const, source: { connectionId: 'web', path: '/m' } };

    it('is on or off for a device with the actions `on` and `off`, without anybody editing it', () => {
      expect(described([{ key: 'on' }, { key: 'off' }, { key: 'toggle' }])).toEqual({
        on: [{ state: 'on', value: true }],
        off: [{ state: 'on', value: false }],
        toggle: undefined,
      });
      const mqtt = MqttDeviceDefinitionSchema.parse({
        serverId: 1,
        actions: ['on', 'off'].map((key) => ({ key, name: key, request: { topic: 'x' } })),
      });
      expect(mqttDescriptionOf({ id: 'a', name: 'Saw', definition: mqtt }).parts[0].actions[1].sets).toEqual([
        { state: 'on', value: false },
      ]);
    });

    it('is unknown for every other action until somebody says it', () => {
      expect(described([{ key: 'on' }, { key: 'stop' }])).toEqual({ on: undefined, stop: undefined });
      expect(described([{ key: 'relay_on' }, { key: 'relay_off' }, { key: 'ON' as never }].slice(0, 2))).toEqual({
        relay_on: undefined,
        relay_off: undefined,
      });
    });

    it('is not compared with a state that only happens to be called `on`', () => {
      expect(described([{ key: 'on' }, { key: 'off' }], [mode]).off).toEqual([{ state: 'on-off', value: false }]);
    });

    it('is what the action says, with a fixed value or what is given to it', () => {
      const speed = { key: 'speed', name: 'Speed', type: 'number' as const };
      expect(
        described([
          { key: 'on', sets: [{ state: 'spindle', value: true }] },
          { key: 'off' },
          { key: 'speed', arguments: [speed], sets: [{ state: 'speed', argument: 'speed' }] },
        ]),
      ).toEqual({
        on: [{ state: 'spindle', value: true }],
        off: [{ state: 'on', value: false }],
        speed: [{ state: 'speed', argument: 'speed' }],
      });
    });
  });
});
