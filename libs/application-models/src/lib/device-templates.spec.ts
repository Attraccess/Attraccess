import { customDeviceReasonText } from './custom-device-reasons';
import { withoutTrailingSlash, type CustomDeviceTemplateValues } from './device-template-types';
import { HTTP_DEVICE_TEMPLATES } from './http-device-templates';
import { HttpDeviceDefinitionSchema } from './http-device';
import { MQTT_DEVICE_TEMPLATES } from './mqtt-device-templates';
import { MqttDeviceDefinitionSchema } from './mqtt-device';

const buildHttp = (id: string, values: CustomDeviceTemplateValues, language: 'en' | 'de' = 'en') => {
  const template = HTTP_DEVICE_TEMPLATES.find((candidate) => candidate.id === id);
  if (!template) throw new Error(`No template ${id}`);
  return template.build(values, language);
};

const build = (id: string, values: CustomDeviceTemplateValues, language: 'en' | 'de' = 'en') => {
  const template = MQTT_DEVICE_TEMPLATES.find((candidate) => candidate.id === id);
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

describe('templates of HTTP devices and of MQTT devices', () => {
  it('are listed by kind, and each makes a definition of its own kind', () => {
    expect(HTTP_DEVICE_TEMPLATES.map(({ id }) => id)).toEqual(['switch-http']);
    expect(MQTT_DEVICE_TEMPLATES.map(({ id }) => id)).toEqual([
      'tasmota-plug',
      'zigbee2mqtt-plug',
      'zigbee2mqtt-sensor',
      'switch-mqtt',
      'esphome-mqtt',
    ]);
    const http = buildHttp('switch-http', FILLED['switch-http']);
    expect(http.connections).toEqual([expect.objectContaining({ baseUrl: 'http://10.0.0.5' })]);
    expect(http).not.toHaveProperty('events');
    expect(http).not.toHaveProperty('availability');
    for (const { id } of MQTT_DEVICE_TEMPLATES) {
      const definition = build(id, FILLED[id]);
      expect(definition.serverId).toBe(1);
      expect(definition).not.toHaveProperty('connections');
    }
  });

  it.each(MQTT_DEVICE_TEMPLATES.map(({ id }) => id))('%s makes a complete definition in both languages', (id) => {
    for (const language of ['en', 'de'] as const) {
      const definition = build(id, FILLED[id], language);
      expect(MqttDeviceDefinitionSchema.parse(definition)).toEqual(definition);
      expect(definition.states.length).toBeGreaterThan(0);
    }
    expect(build(id, FILLED[id], 'de').states[0].name).not.toBe(build(id, FILLED[id], 'en').states[0].name);
  });

  it('name the logo of the project they are made for', () => {
    expect(MQTT_DEVICE_TEMPLATES.map(({ id }) => [id, build(id, FILLED[id]).picture?.logo])).toEqual([
      ['tasmota-plug', 'tasmota'],
      ['zigbee2mqtt-plug', 'zigbee2mqtt'],
      ['zigbee2mqtt-sensor', 'zigbee2mqtt'],
      ['switch-mqtt', undefined],
      ['esphome-mqtt', 'esphome'],
    ]);
  });

  it('switch-http makes a complete definition in both languages', () => {
    for (const language of ['en', 'de'] as const) {
      const definition = buildHttp('switch-http', FILLED['switch-http'], language);
      expect(HttpDeviceDefinitionSchema.parse(definition)).toEqual(definition);
      expect(definition.states.length).toBeGreaterThan(0);
    }
  });

  it('knows the topics of Tasmota and lets the plug confirm', () => {
    const { availability, states, actions } = build('tasmota-plug', FILLED['tasmota-plug']);
    expect(availability).toMatchObject({ topic: 'tele/laser/LWT', online: 'Online', offline: 'Offline' });
    expect(states.map(({ key, source, path }) => [key, source.topic, path])).toEqual([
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
    expect(buildHttp('switch-http', { ...FILLED['switch-http'], statePath: '' }).states).toEqual([]);
    expect(build('switch-mqtt', { serverId: 1, commandTopic: 'lamp/set' })).toMatchObject({
      states: [],
      actions: [{ request: { payload: 'ON' } }, { request: { payload: 'OFF' } }],
    });
    const sensor = build('esphome-mqtt', { serverId: 1, prefix: 'laser', powerId: 'power' });
    expect(sensor).toMatchObject({ actions: [], states: [{ key: 'power' }] });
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

describe('withoutTrailingSlash', () => {
  it('cuts every slash at the end and nothing else', () => {
    expect(withoutTrailingSlash('http://host/')).toBe('http://host');
    expect(withoutTrailingSlash('tele/dust///')).toBe('tele/dust');
    expect(withoutTrailingSlash('/a/b')).toBe('/a/b');
    expect(withoutTrailingSlash('///')).toBe('');
    expect(withoutTrailingSlash('')).toBe('');
  });

  it('is fast on a very long run of slashes', () => {
    const started = Date.now();
    expect(withoutTrailingSlash(`x${'/'.repeat(200_000)}y/`)).toBe(`x${'/'.repeat(200_000)}y`);
    expect(Date.now() - started).toBeLessThan(500);
  });
});
