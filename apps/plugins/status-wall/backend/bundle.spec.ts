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

const selection = { all: false, resourceIds: [1], groupIds: [] };
const post = (body: object) => request(plugin.app.getHttpServer()).post('/status-wall/walls').send(body);

it('gives every body its DTO class', () => {
  expect(bodyClasses(plugin.controllers)).toEqual({
    'WallsController.create': 'WallBody',
    'WallsController.update': 'WallBody',
  });
});

it('passes a valid body on as sent, without unknown fields', async () => {
  await post({ name: 'Hall', selection, extra: true }).expect(201);
  expect(plugin.service).toHaveBeenCalledWith('create', expect.anything(), { name: 'Hall', selection });
});

it.each([
  ['a missing name', { selection }, 'name'],
  ['a list as selection', { name: 'Hall', selection: [] }, 'selection must be an object'],
  ['a numeric name instead of converting it', { name: 123, selection }, 'name must be a string'],
  [
    '"false" instead of converting it to true',
    { name: 'Hall', selection: { ...selection, all: 'false' } },
    'selection.all must be a boolean value',
  ],
])('refuses %s', async (_case, body, message) => {
  const response = await post(body).expect(400);
  expect(response.body.message.join()).toContain(message);
  expect(plugin.service).not.toHaveBeenCalled();
});
