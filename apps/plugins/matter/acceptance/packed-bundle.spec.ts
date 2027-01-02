import request from 'supertest';
import { ADMIN, bootHost, type Host } from './host.test-utils';

// Needs `build-backend` first (the e2e target depends on it). Regression for the packed plugin: the bundle carries no
// constructor type metadata, so constructor parameters without @Inject resolve to undefined and the routes 500.
describe('Matter plugin packed bundle in the host', () => {
  let host: Host;
  beforeAll(async () => {
    host = await bootHost({ source: 'bundle' });
  }, 60_000);
  afterAll(async () => host.close());

  it('has no constructor type metadata, so the test below really exercises explicit injection', () => {
    const plugin = require('../package/dist/index.js').default;
    const { controllers, providers } = plugin.register(host.context);
    const classes = [...controllers, ...providers].filter((entry) => typeof entry === 'function');
    expect(classes.length).toBeGreaterThan(5);
    for (const entry of classes) {
      expect([entry.name, Reflect.getMetadata('design:paramtypes', entry)]).toEqual([entry.name, undefined]);
    }
  });

  it('serves the settings and status routes to an admin', async () => {
    const api = request(host.app.getHttpServer());
    const status = await api.get('/api/matter/connection/status').set(ADMIN).expect(200);
    expect(status.body).toMatchObject({ state: 'not_configured', wireVersion: 1 });
    const settings = await api.get('/api/matter/connection').set(ADMIN).expect(200);
    expect(settings.body).toMatchObject({ credentialConfigured: false });
    expect(host.logs.filter((line) => line.startsWith('error'))).toEqual([]);
  });

  it('still refuses users without the Matter keys', async () => {
    await request(host.app.getHttpServer())
      .get('/api/matter/connection/status')
      .set({ 'x-test-permissions': 'resources.update' })
      .expect(403);
  });
});
