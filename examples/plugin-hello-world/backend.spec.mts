import 'reflect-metadata';
import type { PluginContext } from '@attraccess/plugins-backend-sdk';
import type { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import passport from 'passport';
import { Strategy } from 'passport-custom';
import request from 'supertest';
import { afterAll, beforeAll, expect, it, vi } from 'vitest';
import plugin from './backend/plugin';

// Stands in for the host: its `session` strategy decides who is signed in, the plugin only asks for a sign-in.
const context = {
  logger: { log: vi.fn(), warn: vi.fn() },
  onEvent: vi.fn(),
  mqtt: { subscribe: vi.fn(), publish: vi.fn() },
  hostData: { users: { getDisplayNames: vi.fn(async () => new Map([[1, 'Jan']])) } },
} as unknown as PluginContext;
let app: INestApplication;

beforeAll(async () => {
  passport.use(
    'session',
    new Strategy((req, done) => done(null, req.headers.authorization === 'Bearer valid' ? { id: 1 } : undefined)),
  );
  const testingModule = await Test.createTestingModule({ imports: [plugin.register(context)] }).compile();
  app = testingModule.createNestApplication({ logger: false });
  await app.init();
});

afterAll(async () => {
  await app.close();
  passport.unuse('session');
});

it('refuses the greetings to a visitor who is not signed in', async () => {
  const response = await request(app.getHttpServer()).get('/hello-world/greetings');
  expect(response.status).toBe(401);
  expect(response.text).not.toContain('Jan');
  expect(context.hostData.users.getDisplayNames).not.toHaveBeenCalled();
});

it('returns the greetings to a signed-in user', async () => {
  await request(app.getHttpServer())
    .get('/hello-world/greetings')
    .set('Authorization', 'Bearer valid')
    .expect(200, { greetings: ['Hello, Jan!'] });
});
