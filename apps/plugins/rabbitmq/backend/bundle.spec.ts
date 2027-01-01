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

const put = (path: string, body: object) => request(plugin.app.getHttpServer()).put(`/rabbitmq/${path}`).send(body);

it('gives every body its DTO class', () => {
  expect(bodyClasses(plugin.controllers)).toEqual({
    'RabbitmqSettingsController.update': 'UpdateRabbitmqServerSettingsDto',
    'RabbitmqUsersController.setPermissions': 'RabbitmqPermissionDto',
    'RabbitmqUsersController.upsert': 'UpsertRabbitmqUserDto',
  });
});

it('passes a user on as sent, with the password as typed and without unknown fields', async () => {
  await put('users/2/device', { password: ' p ', tags: [], permissions: [{ vhost: '/' }], extra: 1 }).expect(200);
  expect(plugin.service).toHaveBeenCalledWith('upsertUser', 2, 'device', {
    password: ' p ',
    tags: [],
    permissions: [{ vhost: '/' }],
  });
});

it.each([
  ['users/2/device', { password: 42 }, 'password must be a string'],
  ['users/2/device', { password: 'p', permissions: [{ vhost: ' ' }] }, 'permissions.0.vhost must not be empty'],
  ['users/2/device/permissions', { vhost: '/', read: 1 }, 'read must be a string'],
])('refuses a wrong body of %s before anything is written', async (path, body, message) => {
  const response = await put(path, body).expect(400);
  expect(response.body.message).toEqual([message]);
  expect(plugin.service).not.toHaveBeenCalled();
});
