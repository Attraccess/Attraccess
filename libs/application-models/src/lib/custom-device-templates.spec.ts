import { CustomDeviceDefinitionSchema } from './custom-device';
import { customDeviceReasonText } from './custom-device-reasons';
import {
  CUSTOM_DEVICE_TEMPLATES,
  customDeviceTemplatesOf,
  type CustomDeviceTemplateValues,
} from './custom-device-templates';

const build = (id: string, values: CustomDeviceTemplateValues, language: 'en' | 'de' = 'en') => {
  const template = CUSTOM_DEVICE_TEMPLATES.find((candidate) => candidate.id === id);
  if (!template) throw new Error(`No template ${id}`);
  return template.build(values, language);
};

const FILLED: Record<string, CustomDeviceTemplateValues> = {
  'tasmota-plug': { serverId: 1, topic: 'laser' },
  'zigbee2mqtt-plug': { serverId: 1, friendlyName: 'Laser plug' },
  'zigbee2mqtt-sensor': { serverId: 1, friendlyName: 'Door', measures: 'contact', availability: true },
  'switch-http': { address: 'http://10.0.0.5', onPath: '/on', offPath: '/off', statePath: '/state' },
  'switch-mqtt': { serverId: 1, commandTopic: 'lamp/set', stateTopic: 'lamp' },
  'esphome-mqtt': { serverId: 1, prefix: 'laser/', switchId: 'relay', powerId: 'power', energyId: 'energy' },
};

describe('templates of HTTP and MQTT devices', () => {
  it('belong to one kind, and a definition has only what the kind allows', () => {
    expect(customDeviceTemplatesOf('http').map(({ id }) => id)).toEqual(['switch-http']);
    expect(customDeviceTemplatesOf('mqtt').map(({ id }) => id)).toEqual([
      'tasmota-plug',
      'zigbee2mqtt-plug',
      'zigbee2mqtt-sensor',
      'switch-mqtt',
      'esphome-mqtt',
    ]);
    for (const { id, kind } of CUSTOM_DEVICE_TEMPLATES) {
      const { connections, states, actions, events, availability } = build(id, FILLED[id]);
      const parts = [
        ...connections.map((it) => it.kind),
        ...states.map(({ source }) => source.kind),
        ...actions.map(({ request }) => request.kind),
      ];
      expect(new Set(parts)).toEqual(new Set([kind]));
      if (kind === 'http') expect([events.length, availability]).toEqual([0, null]);
    }
  });

  it.each(CUSTOM_DEVICE_TEMPLATES.map(({ id }) => id))('%s makes a complete definition in both languages', (id) => {
    for (const language of ['en', 'de'] as const) {
      const definition = build(id, FILLED[id], language);
      expect(CustomDeviceDefinitionSchema.parse(definition)).toEqual(definition);
      expect(definition.states.length).toBeGreaterThan(0);
    }
    expect(build(id, FILLED[id], 'de').states[0].name).not.toBe(build(id, FILLED[id], 'en').states[0].name);
  });

  it('knows the topics of Tasmota and lets the plug confirm', () => {
    const { availability, states, actions } = build('tasmota-plug', FILLED['tasmota-plug']);
    expect(availability).toMatchObject({ topic: 'tele/laser/LWT', online: 'Online', offline: 'Offline' });
    expect(states.map(({ key, source, path }) => [key, 'topic' in source && source.topic, path])).toEqual([
      ['on', 'stat/laser/POWER', null],
      ['power', 'tele/laser/SENSOR', 'ENERGY.Power'],
      ['energy', 'tele/laser/SENSOR', 'ENERGY.Total'],
      ['voltage', 'tele/laser/SENSOR', 'ENERGY.Voltage'],
      ['current', 'tele/laser/SENSOR', 'ENERGY.Current'],
    ]);
    expect(states[2].cumulative).toBe(true);
    expect(actions[0].request).toMatchObject({
      topic: 'cmnd/laser/POWER',
      payload: 'ON',
      reply: { topic: 'stat/laser/POWER', timeoutSeconds: 10 },
    });
  });

  it('asks for the availability of Zigbee2MQTT only when it is switched on there', () => {
    expect(build('zigbee2mqtt-plug', FILLED['zigbee2mqtt-plug']).availability).toBeNull();
    expect(build('zigbee2mqtt-sensor', FILLED['zigbee2mqtt-sensor']).availability).toMatchObject({
      topic: 'zigbee2mqtt/Door/availability',
      path: 'state',
      online: 'online',
    });
    expect(
      build('zigbee2mqtt-sensor', { ...FILLED['zigbee2mqtt-sensor'], measures: 'climate' }).states.map((s) => s.key),
    ).toEqual(['temperature', 'humidity', 'battery']);
  });

  it('leaves out what is not filled in', () => {
    expect(build('switch-http', { ...FILLED['switch-http'], statePath: '' }).states).toEqual([]);
    expect(build('switch-mqtt', { serverId: 1, commandTopic: 'lamp/set' })).toMatchObject({
      states: [],
      actions: [{ request: { payload: 'ON' } }, { request: { payload: 'OFF' } }],
    });
    const sensor = build('esphome-mqtt', { serverId: 1, prefix: 'laser', powerId: 'power' });
    expect(sensor).toMatchObject({ type: 'sensor', actions: [], states: [{ key: 'power' }] });
  });
});

describe('reasons', () => {
  it('have a text unless they say it themselves', () => {
    expect(customDeviceReasonText('stale')).toEqual({ en: expect.any(String), de: expect.any(String) });
    expect(customDeviceReasonText('HTTP 404')).toBeNull();
    expect(customDeviceReasonText('toString')).toBeNull();
    expect(customDeviceReasonText(null)).toBeNull();
  });
});
