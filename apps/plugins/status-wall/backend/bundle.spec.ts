// Request validation in the built plugin. The other specs run through ts-jest, which emits decorator metadata itself and
// so cannot tell whether the bundle carries the DTO classes. The pipe options are those of the host's main.bootstrap.ts.
import { ValidationPipe, type INestApplication, type Type } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import type { PluginBackendModule, PluginContext } from '@attraccess/plugins-backend-sdk';
import { execFileSync } from 'node:child_process';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import request from 'supertest';

let directory: string;
let app: INestApplication;
const create = jest.fn((_user: unknown, body: unknown) => Promise.resolve(body));

beforeAll(async () => {
  directory = await mkdtemp(join(tmpdir(), 'status-wall-bundle-'));
  const bundle = join(directory, 'dist', 'index.js');
  execFileSync(process.execPath, [
    resolve(__dirname, '../../scripts/esbuild-backend.mjs'),
    '--entry',
    resolve(__dirname, 'plugin.ts'),
    '--outfile',
    bundle,
  ]);
  const bundled = { exports: {} as { default: PluginBackendModule } };
  // `new Function` keeps the bundle in the test's realm, where reflect-metadata is loaded, as it is in the host.
  new Function('require', 'module', 'exports', await readFile(bundle, 'utf8'))(require, bundled, bundled.exports);
  const controllers = bundled.exports.default.register({} as PluginContext).controllers as Type<object>[];
  const walls = controllers.find((controller) => controller.name === 'WallsController') as Type<object>;
  Reflect.deleteMetadata('__guards__', walls); // authorisation is covered elsewhere
  const module = await Test.createTestingModule({ controllers: [walls] })
    .useMocker(() => ({ create }))
    .compile();
  app = module.createNestApplication();
  app.useGlobalPipes(
    new ValidationPipe({ whitelist: true, transform: true, transformOptions: { enableImplicitConversion: true } }),
  );
  await app.init();
}, 60_000);

afterAll(async () => {
  await app?.close();
  await rm(directory, { recursive: true, force: true });
});

beforeEach(() => create.mockClear());

const selection = { all: false, resourceIds: [1], groupIds: [] };
const post = (body: object) => request(app.getHttpServer()).post('/status-wall/walls').send(body);

it('passes a valid body on as sent, without unknown fields', async () => {
  const { body } = await post({ name: 'Hall', selection, extra: true }).expect(201);
  expect(body).toEqual({ name: 'Hall', selection });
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
  expect(create).not.toHaveBeenCalled();
});
