import { resolve } from 'node:path';
import request from 'supertest';
import { bodyClasses, bootBuiltPlugin, type BuiltPluginApp } from '../../scripts/built-plugin.test-utils';

let plugin: BuiltPluginApp;
beforeAll(async () => {
  plugin = await bootBuiltPlugin(resolve(__dirname, 'plugin.ts'));
}, 180_000);
afterAll(() => plugin?.app.close());
beforeEach(() => plugin.service.mockReset());

it('boots without Nest warning about missing decorator metadata', () => {
  expect(plugin.warnings).toEqual([]);
});

it('gives every body its DTO class', () => {
  expect(bodyClasses(plugin.controllers)).toEqual({
    'Zigbee2MqttController.create': 'BridgeDto',
    'Zigbee2MqttController.discovery': 'DiscoveryDto',
    'Zigbee2MqttController.saveSettings': 'SettingsDto',
    'Zigbee2MqttController.update': 'BridgeDto',
  });
});

it.each([
  ['post', 'bridges', { mqttServerId: 0, baseTopic: 'zigbee2mqtt' }, 'mqttServerId must be the id of an MQTT server'],
  ['put', 'bridges/1', { mqttServerId: 1, baseTopic: 5 }, 'baseTopic is required'],
  ['post', 'discovery', { serverIds: 1 }, 'serverIds must be an array'],
  ['put', 'settings', { pictures: 'false' }, 'pictures is required'],
] as const)('refuses a wrong body of %s %s before anything is changed', async (method, path, body, message) => {
  const response = await request(plugin.app.getHttpServer())[method](`/zigbee2mqtt/${path}`).send(body).expect(400);
  expect(response.body.message).toEqual([message]);
  expect(plugin.service).not.toHaveBeenCalled();
});
