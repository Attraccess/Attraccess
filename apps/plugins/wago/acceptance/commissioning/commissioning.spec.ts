import request from 'supertest';
import { ADDRESS } from '../../backend/setup/setup.test-utils';
import type { SetupView } from '../../shared/setup';
import { commissioningFixture } from './fixture';

jest.mock('../../backend/ssh/session', () => jest.requireActual('../../backend/setup/setup.test-utils').sessionMock());
jest.mock('../../backend/ssh/host-identity', () =>
  jest.requireActual('../../backend/setup/setup.test-utils').hostIdentityMock(),
);
jest.mock('../../backend/setup/recognise', () =>
  jest.requireActual('../../backend/setup/setup.test-utils').recogniseMock(),
);
// Nothing may look at the network the test runs in.
jest.mock('../../backend/setup/discovery', () => ({
  searchRange: jest.fn(async () => ({ addresses: ['10.99.0.7'], unknown: false })),
  findWagoControllers: jest.fn(async (addresses: string[]) => addresses),
}));

describe('controller setup through the HTTP API (fixture controller)', () => {
  let fixture: Awaited<ReturnType<typeof commissioningFixture>>;
  beforeEach(async () => {
    fixture = await commissioningFixture();
  });
  afterEach(async () => {
    await fixture?.close();
  });

  const api = () => request(fixture.app.getHttpServer());
  async function settled(id: number): Promise<SetupView> {
    for (let tries = 0; tries < 1_500; tries++) {
      const { body } = await api().get(`/api/wago/setup/${id}`).expect(200);
      if (body.state !== 'running') return body;
      await new Promise((resolve) => setTimeout(resolve, 20));
    }
    throw new Error('The setup did not finish');
  }

  it('finds the controller, checks it, sets it up and keeps every secret out of the answers', async () => {
    const found = await api().get('/api/wago/setup/discovery').expect(200);
    expect(found.body).toEqual({
      controllers: [{ address: ADDRESS, model: null, registeredAs: null }],
      rangeUnknown: false,
    });
    fixture.controller.rootPasswords = ['fixture-password'];
    const refused = await api().post('/api/wago/setup/check').send({ address: ADDRESS }).expect(201);
    expect(refused.body).toMatchObject({ ok: false, failure: { code: 'password-refused' } });
    const login = { address: ADDRESS, password: 'fixture-password' };
    const checked = await api().post('/api/wago/setup/check').send(login).expect(201);
    expect(checked.body).toEqual({ ok: true, model: '751-9301', firmware: '31' });
    const started = await api()
      .post('/api/wago/setup')
      .send({ ...login, name: 'Pool house' })
      .expect(201);
    const done = await settled(started.body.setup.id);
    expect(done).toMatchObject({ state: 'done', name: 'Pool house', failure: null });
    const listed = await api().get('/api/wago/setup').expect(200);
    expect(listed.body).toEqual([]);
    const answers = JSON.stringify([refused.body, checked.body, started.body, done, fixture.world().output]);
    for (const secret of ['fixture-password', 'mqtt-fixture-secret', 'claim-fixture-secret', 'PRIVATE KEY'])
      expect(answers).not.toContain(secret);
  }, 60_000);

  it('reports why a setup failed and finishes it when tried again', async () => {
    await api().post('/fixture/fail-preparation').expect(200);
    const started = await api().post('/api/wago/setup').send({ address: ADDRESS, name: 'Pool house' }).expect(201);
    const failed = await settled(started.body.setup.id);
    expect(failed).toMatchObject({ state: 'failed', failure: { code: 'docker-start-timeout', step: 'prepare' } });
    await api().post(`/api/wago/setup/${failed.id}/retry`).expect(201);
    expect(await settled(failed.id)).toMatchObject({ state: 'done' });
  }, 90_000);

  it('rejects a request body that could smuggle a command', async () => {
    await api().post('/api/wago/setup/check').send({ address: ADDRESS, username: 'root; reboot' }).expect(400);
    await api().post('/api/wago/setup').send({ address: ADDRESS, name: ' ' }).expect(400);
  });

  it('keeps the browser fixture controls explicit', async () => {
    await api().get('/fixture/reset').expect(405);
    await api().post('/fixture/unknown').expect(404);
    await api().post('/fixture/own-password').expect(200);
    await api().post('/fixture/hold').expect(200);
    expect(fixture.controller.live).toBe(false);
    await api().post('/fixture/release').expect(200);
    await api().post('/fixture/reset').expect(200);
    expect(fixture.controller.rootPasswords).toEqual(['wago']);
  });
});
