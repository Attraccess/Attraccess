import { ResourceHealthSource, ResourceHealthStatus, ResourceType } from '@attraccess/application-models';
import {
  MqttServer,
  ReleaseDecisionCounter,
  Resource,
  ResourceIntroduction,
  ScadaPluginData,
} from '@attraccess/database-entities';
import { GenericContainer, Wait, type StartedTestContainer } from 'testcontainers';
import { LicenseService, NON_PROFIT_LICENSE_KEY } from '../license/license.service';
import { ResourceHealthService } from '../resources/health/resource-health.service';
import { ResourceMeteringService } from '../resources/metering/resource-metering.service';
import { ResourceOperatingIntervalService } from '../resources/operating-intervals/resource-operating-interval.service';
import { SettingsService } from '../settings/settings.service';
import { McpTestApp, startMcpTestApp } from '../test-utils/mcp-app.test-fixture';
import { ScadaFeedManager } from './feed/scada-feed.manager';
import { eventually, ScadaHost, type Received } from './testing/scada-host.test-fixture';
import { birthValues } from '../database/adapters/scada/scada-broker.test-fixture';

const PUBLIC_URL = 'http://localhost:3000';
const GROUP = 'AppWiring';
const NODE = 'app';
/** "Within about a second": coalescing plus the read, with room for a loaded test host. */
const DDATA_WITHIN_MS = 3_000;

/**
 * The booted application: what people and flows do through its API and services reaches the broker through the
 * real event wiring. Nothing here tells the feed that something changed.
 */
describe('SCADA feed of the running application', () => {
  let broker: StartedTestContainer;
  let app: McpTestApp;
  let host: ScadaHost;

  beforeAll(async () => {
    broker = await new GenericContainer('eclipse-mosquitto:2')
      .withCopyContentToContainer([
        { content: 'listener 1883\nallow_anonymous true\n', target: '/mosquitto/config/mosquitto.conf' },
      ])
      .withExposedPorts(1883)
      .withWaitStrategy(Wait.forLogMessage(/mosquitto version .* running/))
      .start();
    app = await startMcpTestApp(PUBLIC_URL);
    host = await ScadaHost.connect(`mqtt://${broker.getHost()}:${broker.getMappedPort(1883)}`, GROUP);
  }, 240_000);

  afterAll(async () => {
    await host?.close();
    await app?.close();
    await broker?.stop();
  });

  /** The next data of a device that carries the metric. */
  const dataWith = async (device: string, metric: string): Promise<Received> => {
    for (;;) {
      const message = await host.next('DDATA', device, DDATA_WITHIN_MS);
      if (message.metrics.has(metric)) return message;
    }
  };

  it('guards the settings with the license and feeds domain changes to the broker', async () => {
    const admin = await app.createUser([
      'resources.update',
      'resources.create',
      'resources.delete',
      'resources.maintenance.manage',
      'billing.manage',
    ]);
    // What the web frontend sends: its session cookie and its approved origin.
    const browser = { Cookie: `auth-session=${await app.createSessionToken(admin)}`, Origin: PUBLIC_URL };
    const server = await app.db
      .getRepository(MqttServer)
      .save({ name: 'Broker', host: broker.getHost(), port: broker.getMappedPort(1883) });
    const resource = await app.db.getRepository(Resource).save({ name: 'Laser', type: ResourceType.Machine });
    await app.db.getRepository(ResourceIntroduction).save({ resourceId: resource.id, receiverUser: admin });
    const feedUrl = `/api/mqtt/servers/${server.id}/scada`;
    const settings = {
      enabled: true,
      groupId: GROUP,
      edgeNodeId: NODE,
      primaryHostId: null,
      categories: {
        resourceState: true,
        usageSessions: true,
        releaseDecisions: true,
        meters: true,
        maintenance: true,
        deviceHealth: true,
      },
      pluginCategories: {},
      personalData: 'off',
    };

    // Without the module every route of the feed is refused.
    const license = jest.spyOn(app.app.get(LicenseService), 'getLicenseData').mockResolvedValue({
      valid: true,
      modules: ['attractap'],
      usageLimits: {},
      isNonProfit: false,
    });
    for (const refused of [
      app.http.get(feedUrl),
      app.http.get(`${feedUrl}/status`),
      app.http.put(feedUrl).send(settings),
      app.http.post(`${feedUrl}/rebirth`),
      app.http.post(`${feedUrl}/pseudonym-secret`),
    ]) {
      const response = await refused.set(browser).expect(403);
      expect(response.body).toMatchObject({ code: 'LICENSE_MODULE_MISSING', modules: ['scada'] });
    }
    license.mockRestore();
    await app.app.get(SettingsService).updateSystemSettings({ app: { licenseKey: NON_PROFIT_LICENSE_KEY } });

    const outsider = await app.createUser([]);
    await app.http
      .get(feedUrl)
      .set('Cookie', `auth-session=${await app.createSessionToken(outsider)}`)
      .expect(403);
    const defaults = await app.http.get(feedUrl).set(browser).expect(200);
    expect(defaults.body).toMatchObject({
      enabled: false,
      groupId: 'Attraccess',
      personalData: 'off',
      publishValuesAfterBirth: true,
    });
    await app.http
      .put(feedUrl)
      .set(browser)
      .send({ ...settings, publishValuesAfterBirth: 'yes' })
      .expect(400);
    await app.http
      .put(feedUrl)
      .set(browser)
      .send({ ...settings, groupId: 'a/b' })
      .expect(400);
    await app.http
      .put(feedUrl)
      .set(browser)
      .send({ ...settings, categories: { resourceState: true } })
      .expect(400);
    await app.http.post(`${feedUrl}/rebirth`).set(browser).expect(409);

    // Left out, the values after births are on for a new feed.
    const saved = await app.http.put(feedUrl).set(browser).send(settings).expect(200);
    expect(saved.body.publishValuesAfterBirth).toBe(true);
    const device = `resource-${resource.id}`;
    // The real app keeps the default wait of 10 s before the values of a new connection.
    const firstBirth = await host.next('NBIRTH');
    await host.next('DBIRTH', device);
    expect((await birthValues(host, firstBirth, 20_000)).devices.map((message) => message.device)).toEqual([device]);
    await eventually(async () => {
      const status = await app.http.get(`${feedUrl}/status`).set(browser);
      return status.body.state === 'connected' && status.body.publishedDevices === 1;
    }, 'the connected status');
    const audit = await app.db.query(`SELECT "action" FROM "audit_log" WHERE "action" = 'mqtt_server.scada_updated'`);
    expect(audit).toHaveLength(1);

    host.skip();
    await app.http.post(`${feedUrl}/rebirth`).set(browser).expect(202);
    const rebirth = await host.next('NBIRTH');
    await host.next('DBIRTH', device);
    expect((await birthValues(host, rebirth)).devices.map((message) => message.device)).toEqual([device]);

    // Stored off through the API, it stays off when a later update leaves it out. Each save restarts the session.
    host.skip();
    const off = await app.http
      .put(feedUrl)
      .set(browser)
      .send({ ...settings, publishValuesAfterBirth: false })
      .expect(200);
    expect(off.body.publishValuesAfterBirth).toBe(false);
    await host.next('NBIRTH');
    host.skip();
    await app.http.put(feedUrl).set(browser).send(settings).expect(200);
    expect((await app.http.get(feedUrl).set(browser).expect(200)).body.publishValuesAfterBirth).toBe(false);
    await host.next('NBIRTH');
    await host.next('DBIRTH', device);
    host.skip();
    await app.http
      .put(feedUrl)
      .set(browser)
      .send({ ...settings, publishValuesAfterBirth: true })
      .expect(200);
    const backOn = await host.next('NBIRTH');
    await host.next('DBIRTH', device);
    await birthValues(host, backOn, 20_000);
    host.skip();

    const usage = `/api/resources/${resource.id}/usage`;
    host.skip();
    await app.http.post(`${usage}/start`).set(browser).send({}).expect(201);
    const started = await dataWith(device, 'Session/Active');
    expect(started.metrics.get('Session/Active')?.value).toBe(true);
    await eventually(
      () => host.messages.some((m) => m.metrics.get('Release/GrantedCount')?.value === 1),
      'the granted attempt',
      DDATA_WITHIN_MS,
    );

    // A second start is refused: the machine is in use by the first.
    host.skip();
    await app.http.post(`${usage}/start`).set(browser).send({}).expect(400);
    const refused = await dataWith(device, 'Release/DeniedCount');
    expect(refused.metrics.get('Release/LastReason')?.value).toBe('in_use');

    // A project switch, split or whole, changes the project of the running session: nothing ends or starts.
    const running = await app.db.query(
      `SELECT "id" FROM "resource_usage"
       WHERE "resourceId" = $1 AND "endTime" IS NULL AND "usageAction" = 'usage' ORDER BY "id"`,
      [resource.id],
    );
    expect(running).toHaveLength(1);
    const rocket = await app.http.post('/api/projects').set(browser).send({ name: 'Rocket' }).expect(201);
    const comet = await app.http.post('/api/projects').set(browser).send({ name: 'Comet' }).expect(201);
    for (const [mode, projectId, name] of [
      ['split', rocket.body.id, 'Rocket'],
      ['whole-session', null, ''],
      ['split', comet.body.id, 'Comet'],
    ] as const) {
      host.skip();
      const from = host.messages.length;
      await app.http.post(`${usage}/sessions/active/project`).set(browser).send({ mode, projectId }).expect(201);
      const switched = await dataWith(device, 'Session/ProjectName');
      expect(switched.metrics.get('Session/ProjectName')?.value).toBe(name);
      expect(Number(switched.metrics.get('Session/ProjectId')?.value)).toBe(projectId ?? 0);
      // Device data carries only what changed.
      expect([...switched.metrics.keys()].sort()).toEqual(['Session/ProjectId', 'Session/ProjectName']);
      // A rebirth as the barrier: up to it the device got that one DDATA, no death and no new birth.
      await app.http.post(`${feedUrl}/rebirth`).set(browser).expect(202);
      const nodeBirth = await host.next('NBIRTH');
      const reborn = await host.next('DBIRTH', device);
      await birthValues(host, nodeBirth);
      const between = host.messages.slice(from, host.messages.indexOf(nodeBirth));
      expect(between.filter((message) => message.device === device)).toEqual([switched]);
      // A switch is no attempt: the counters are those of the granted start and the refused second one.
      expect(reborn.metrics.get('Release/GrantedCount')?.value).toBe(1);
      expect(reborn.metrics.get('Release/DeniedCount')?.value).toBe(1);
      expect(Number(reborn.metrics.get('Session/Id')?.value)).toBe(running[0].id);
    }

    host.skip();
    await app.http.put(`${usage}/end`).set(browser).send({}).expect(200);
    const ended = await dataWith(device, 'LastSession/Id');
    expect(ended.metrics.get('LastSession/EndReason')?.value).toBe('user');
    // The whole session, under the id it started with, although the splits made more records; its project is the
    // one it ended with.
    expect(Number(ended.metrics.get('LastSession/Id')?.value)).toBe(running[0].id);
    expect(Number(ended.metrics.get('LastSession/ProjectId')?.value)).toBe(comet.body.id);
    expect(ended.metrics.get('LastSession/ProjectName')?.value).toBe('Comet');

    host.skip();
    const maintenance = await app.http
      .post(`/api/resources/${resource.id}/maintenances`)
      .set(browser)
      .send({ startTime: new Date().toISOString(), reason: 'Filter' })
      .expect(201);
    expect((await dataWith(device, 'Maintenance/Active')).metrics.get('Maintenance/Active')?.value).toBe(true);
    host.skip();
    await app.http
      .post(`/api/resources/${resource.id}/maintenances/${maintenance.body.id}/finish`)
      .set(browser)
      .send({})
      .expect(201);
    expect((await dataWith(device, 'Maintenance/Active')).metrics.get('Maintenance/Active')?.value).toBe(false);

    host.skip();
    await app.app.get(ResourceHealthService).reportHealth({
      resourceId: resource.id,
      status: ResourceHealthStatus.UNHEALTHY,
      reason: 'Fan',
      source: ResourceHealthSource.MANUAL,
    });
    expect((await dataWith(device, 'Health/Reason')).metrics.get('Health/Reason')?.value).toBe('Fan');

    host.skip();
    await app.app.get(ResourceOperatingIntervalService).transition(resource.id, 'operating');
    expect((await dataWith(device, 'State/Operating')).metrics.get('State/Operating')?.value).toBe(true);

    // A new meter changes the device's metric set: it is born again.
    host.skip();
    const meter = await app.http
      .post(`/api/resources/${resource.id}/metering/meters`)
      .set(browser)
      .send({ name: 'Energy kWh' })
      .expect(201);
    await host.next('DDEATH', device, DDATA_WITHIN_MS);
    await host.next('DBIRTH', device, DDATA_WITHIN_MS);
    // Its values follow the new birth.
    await host.next('DDATA', device, DDATA_WITHIN_MS);
    host.skip();
    await app.app
      .get(ResourceMeteringService)
      .report(resource.id, meter.body.id, { kind: 'reading', value: '2.5', mode: 'increment' });
    const metric = `Meter/${meter.body.id}/Value`;
    expect((await dataWith(device, metric)).metrics.get(metric)?.value).toBe(2.5);

    const pluginData = app.db.getRepository(ScadaPluginData);
    await pluginData.save({
      pluginName: 'qa',
      targetKey: `resource:${resource.id}`,
      resourceId: resource.id,
      deviceKey: null,
      metrics: [],
      values: {},
    });

    // The granted start and the refused one were counted; the counters go with the resource.
    const counters = app.db.getRepository(ReleaseDecisionCounter);
    expect(await counters.countBy({ resourceId: resource.id })).toBeGreaterThan(0);

    host.skip();
    await app.http.delete(`/api/resources/${resource.id}`).set(browser).expect(200);
    await host.next('DDEATH', device, DDATA_WITHIN_MS);
    expect(await counters.countBy({ resourceId: resource.id })).toBe(0);
    await eventually(
      async () => (await pluginData.countBy({ resourceId: resource.id })) === 0,
      'the plugin data of the deleted resource to be gone',
      DDATA_WITHIN_MS,
    );

    // Editing a server must not move its feed onto another feed's broker with the same identity.
    const spare = await app.db.getRepository(MqttServer).save({ name: 'Spare', host: broker.getHost(), port: 1 });
    await app.http.put(`/api/mqtt/servers/${spare.id}/scada`).set(browser).send(settings).expect(200);
    const moved = await app.http
      .put(`/api/mqtt/servers/${spare.id}`)
      .set(browser)
      .send({ port: broker.getMappedPort(1883) })
      .expect(409);
    expect(moved.body.message).toContain('already publishes this group ID and edge node ID to the same broker');
    expect(moved.body.message).toContain("Change the edge node ID in this server's SCADA feed section first");
    expect(await app.db.getRepository(MqttServer).findOneByOrFail({ id: spare.id })).toMatchObject({ port: 1 });
    // Any other edit is never held up, and neither is a server whose feed is off.
    await app.http.put(`/api/mqtt/servers/${spare.id}`).set(browser).send({ name: 'Spare broker' }).expect(200);
    await app.http
      .put(`/api/mqtt/servers/${spare.id}/scada`)
      .set(browser)
      .send({ ...settings, enabled: false })
      .expect(200);
    await app.http
      .put(`/api/mqtt/servers/${spare.id}`)
      .set(browser)
      .send({ port: broker.getMappedPort(1883) })
      .expect(200);

    // Shutting the API down says goodbye before the database goes.
    host.skip();
    await app.app.get(ScadaFeedManager).beforeApplicationShutdown();
    await host.next('NDEATH');
  }, 120_000);
});
