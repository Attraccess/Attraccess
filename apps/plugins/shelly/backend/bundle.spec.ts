import { resolve } from 'node:path';
import request from 'supertest';
import { bodyClasses, bootBuiltPlugin, type BuiltPluginApp } from '../../scripts/built-plugin.test-utils';

let plugin: BuiltPluginApp;
beforeAll(async () => {
  plugin = await bootBuiltPlugin(resolve(__dirname, 'plugin.ts'));
}, 180_000);
afterAll(() => plugin?.app.close());
beforeEach(() => plugin.service.mockReset());

it('gives every body its DTO class', () => {
  expect(bodyClasses(plugin.controllers)).toEqual({
    'ShellyController.add': 'AddShellyDeviceDto',
    'ShellyController.configureMqtt': 'ShellyMqttConfigDto',
    'ShellyController.discover': 'ShellyDiscoveryDto',
    'ShellyController.setAuth': 'ShellyPasswordDto',
    'ShellyController.startFirmwareUpdate': 'ShellyFirmwareUpdateDto',
    'ShellyController.storeCredentials': 'ShellyPasswordDto',
    'ShellyZigbeeController.link': 'ShellyZigbeeLinkDto',
  });
});

it.each([
  ['post', 'devices', { ipAddress: '192.0.2.7', name: 5 }, 'name must be a string'],
  ['post', 'discovery', { cidr: 24 }, 'cidr must be a string'],
  ['put', 'zigbee/a8032ab12345/link', { deviceId: 'kitchen' }, 'deviceId has to be a Zigbee address'],
] as const)('refuses a wrong body of %s %s before a device is contacted', async (method, path, body, message) => {
  const response = await request(plugin.app.getHttpServer())[method](`/shelly/${path}`).send(body).expect(400);
  expect(response.body.message).toEqual([message]);
  expect(plugin.service).not.toHaveBeenCalled();
});
