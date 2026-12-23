import { INestApplication } from '@nestjs/common';
import { DataSource } from 'typeorm';
import {
  Attractap,
  NFCCard,
  Resource,
  ResourceIntroduction,
  ResourceIntroductionHistoryItem,
  ResourceMaintenance,
  User,
} from '@attraccess/database-entities';
import {
  IntroductionHistoryAction,
  ResourceHealthSource,
  ResourceHealthStatus,
  ResourceType,
} from '@attraccess/application-models';
import { SettingsService } from '../settings/settings.service';
import { AttractapGateway } from '../attractap/websockets/websocket.gateway';
import { WebsocketService } from '../attractap/websockets/websocket.service';
import { AttractapEvent, AttractapEventType, AuthenticatedWebSocket } from '../attractap/websockets/websocket.types';
import { MaintenanceRequestService } from '../resources/maintenances/maintenance-request.service';
import { ResourceHealthService } from '../resources/health/resource-health.service';
import { SessionService } from '../users-and-auth/auth/session.service';
import { RbacService } from '../users-and-auth/rbac/rbac.service';
import { EnrollmentLimitsService } from '../device-enrollment/enrollment-limits.service';
import { bootstrap } from '../main.bootstrap';
import { DesktopFixture, buildProbe, waitFor } from './desktop-simulator.fixture';
import { withDesktopCleanup } from './desktop-simulator-cleanup';
import { disposeStorage, provisionDatabase } from '../test/desktop-real-api.test-fixture';

// ATT-1567: maintenance, problem reports and faults at the Touch reader, through the real API and the real
// desktop simulator.
const nonProfitLicense =
  'I AM USING THIS SOFTWARE ONLY FOR NON-PROFIT AND COMPLY TO ALL TERMS OF THE LICENSE.md at https://github.com/Attraccess/Attraccess/blob/main/LICENSE.md';
const REPORT = 'Emergency stop is stuck';
// The button for managers on the resource page (LV_SYMBOL_SETTINGS).
const GEAR = '\uF013';

describe('maintenance at the reader against an isolated real API and the desktop simulator', () => {
  let app: INestApplication;
  let db: DataSource;
  let endpoint: string;
  let prefix: string;
  let fixture: DesktopFixture | undefined;
  let reader: Attractap;
  let resource: Resource;
  let admin: User | undefined;

  beforeAll(async () => {
    await buildProbe();
    await provisionDatabase();
    const boot = await bootstrap();
    app = boot.app;
    prefix = `/${boot.globalPrefix}`;
    db = app.get(DataSource);
    await app.get(SettingsService).updateLicenseKeys(() => [nonProfitLicense]);
    await app.get(SettingsService).updateSystemSettings({ app: { defaultLanguage: 'de' } });
    await app.listen(0, '127.0.0.1');
    const address = app.getHttpServer().address();
    if (!address || typeof address === 'string') throw new Error('API did not bind TCP');
    endpoint = `http://127.0.0.1:${address.port}`;
  }, 420_000);

  afterEach(async () => {
    await fixture?.dispose();
    fixture = undefined;
    if (db?.isInitialized) await db.getRepository(NFCCard).clear();
  });
  afterAll(async () => {
    await withDesktopCleanup(
      async () => app?.close(),
      async () => {
        if (db?.isInitialized) await db.destroy();
      },
      disposeStorage,
    );
  });

  const desktop = () => fixture as DesktopFixture;

  async function grant(user: User, name: string, permission: string) {
    const rbac = app.get(RbacService);
    const granted = new Set([permission]);
    const role = await rbac.createRole({ name, permissionKeys: [permission] }, granted, {
      actor: { id: null, authenticationMethod: null },
    });
    await rbac.assignRole(user.id, role.id, granted);
  }

  async function post(user: User, path: string, body: object) {
    const token = await app.get(SessionService).createSession(user);
    desktop().diagnostics.remember(token);
    return fetch(`${endpoint}${prefix}${path}`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    });
  }

  const saveUser = (name: string) =>
    db
      .getRepository(User)
      .save({ username: name, email: `${name}@example.invalid`, isEmailVerified: true, locale: 'de' });

  async function approve(code: string): Promise<boolean> {
    if (!admin) {
      admin = await saveUser('maintenance-pairing-admin');
      await grant(admin, 'Maintenance pairing', 'resources.update');
    }
    const resolved = await post(admin, '/attractap/pairings/resolve', { code });
    if (!resolved.ok) return false;
    const pairing = (await resolved.json()) as { id: string };
    const body = { code, mode: 'new', name: 'Maintenance simulator' };
    return (await post(admin, `/attractap/pairings/${pairing.id}/approve`, body)).ok;
  }

  function socket(): AuthenticatedWebSocket {
    const found = [...app.get(WebsocketService).sockets.values()].filter((item) => item.readerId === reader.id);
    if (found.length !== 1) throw new Error(`Expected one connection for reader ${reader.id}, got ${found.length}`);
    return found[0];
  }

  /** Pairs a simulator and gives it a machine; ends on the lock screen of that machine. */
  async function start(scenario: string) {
    Object.assign(app.get(EnrollmentLimitsService), new EnrollmentLimitsService());
    fixture = new DesktopFixture(endpoint, scenario, approve);
    await fixture.start();
    const observed = await desktop().command('inspect');
    await desktop().screen('set-pin');
    await desktop().command('edit', { text: '1234' });
    reader = await db.getRepository(Attractap).findOneByOrFail({ id: observed.readerId });
    resource = await db.getRepository(Resource).save({ name: `Mill ${reader.id}`, type: ResourceType.Machine });
    reader.resources = [resource];
    await db.getRepository(Attractap).save(reader);
    await app.get(AttractapGateway).sendResourceList(reader.id);
    await desktop().click(resource.name);
    await desktop().screen('locked');
  }

  /** Creates a person with an introduction and enrolls `card` for them. */
  async function person(name: string, card: number) {
    const user = await saveUser(`${name}-${reader.id}`);
    const introduction = await db
      .getRepository(ResourceIntroduction)
      .save({ resourceId: resource.id, receiverUserId: user.id });
    await db.getRepository(ResourceIntroductionHistoryItem).save({
      introductionId: introduction.id,
      action: IntroductionHistoryAction.GRANT,
      performedByUserId: user.id,
    });
    expect((await post(user, '/attractap/readers/enroll-nfc-card', { readerId: reader.id })).status).toBe(201);
    await desktop().screen('enrollment');
    await desktop().present(card);
    await waitFor(
      () => db.getRepository(NFCCard).exists({ where: { user: { id: user.id }, isActive: true } }),
      'card enrollment',
    );
    await desktop().remove(card);
    await desktop().screen('locked');
    return user;
  }

  async function signIn(card: number) {
    await desktop().screen('locked');
    await desktop().present(card);
    await desktop().screen('details');
    await desktop().remove(card);
  }

  const labels = async () => (await desktop().command('inspect')).labels;
  const maintenances = () =>
    db
      .getRepository(ResourceMaintenance)
      .find({ where: { resourceId: resource.id }, relations: { completedByUser: true }, order: { id: 'ASC' } });

  it('turns a report into a maintenance, shows it to everybody and finishes it', async () => {
    await start('maintenance-report');
    const manager = await person('manager', 0);
    await grant(manager, `Maintenance ${reader.id}`, 'resources.maintenance.manage');
    const worker = await person('worker', 1);
    await app.get(MaintenanceRequestService).createRequest(resource.id, worker.id, REPORT);

    await signIn(0);
    await desktop().click(GEAR);
    // The only report opens directly.
    await desktop().click('Gemeldete Probleme');
    await desktop().text('Gemeldetes Problem');
    await desktop().text(REPORT);
    await desktop().snapshot('report');
    await desktop().click('Wartung starten');
    await desktop().click('1 Tag');
    await desktop().click('Jetzt starten');
    await desktop().text('Wartung gestartet');
    const [started, ...others] = await maintenances();
    expect(others).toHaveLength(0);
    expect(started.reason).toBe(REPORT);
    expect(started.endTime && started.endTime.getTime() - started.startTime.getTime()).toBe(24 * 3600 * 1000);
    await desktop().screen('details');
    await waitFor(
      async () => (await labels()).some((label) => label.startsWith('In Wartung · bis ')),
      'the status line',
    );
    await desktop().text(REPORT);
    await desktop().snapshot('in-maintenance');
    await desktop().click('Abmelden');

    // Signed out and signed in without the right to maintain it: the reason, but no way to manage it.
    await desktop().click(resource.name);
    await desktop().text(REPORT);
    await signIn(1);
    await desktop().text(REPORT);
    expect(await labels()).not.toContain(GEAR);
    await desktop().click('Abmelden');

    await desktop().click(resource.name);
    await signIn(0);
    await desktop().click(GEAR);
    await desktop().click('Wartung beenden');
    await desktop().click('Beenden');
    await desktop().text('Wartung beendet');
    const [finished] = await maintenances();
    expect(finished.completedAt).toBeInstanceOf(Date);
    expect(finished.completedByUser?.id).toBe(manager.id);
  }, 180_000);

  it('removes a fault, and a new report of the device blocks the machine again', async () => {
    await start('maintenance-fault');
    const manager = await person('fault-manager', 0);
    await grant(manager, `Faults ${reader.id}`, 'resources.maintenance.manage');
    const health = app.get(ResourceHealthService);
    const report = () =>
      health.reportHealth({
        resourceId: resource.id,
        identifier: 'Absaugung',
        status: ResourceHealthStatus.UNHEALTHY,
        reason: 'Kein Signal',
        source: ResourceHealthSource.PAYLOAD,
      });
    await report();
    await signIn(0);
    await desktop().text('Absaugung: Kein Signal');
    await desktop().click('Absaugung: Kein Signal');
    await desktop().click('Als gesund markieren');
    await desktop().click('Ist in Ordnung');
    await desktop().text('Störung entfernt');
    expect(await health.isResourceUnhealthy(resource.id)).toBe(false);
    await desktop().screen('details');
    await report();
    await desktop().text('Absaugung: Kein Signal');
  }, 180_000);

  it('sends a reader with older firmware nothing new', async () => {
    await start('maintenance-old-firmware');
    const sent: AttractapEvent[] = [];
    const connection = socket();
    connection.state.maintenance = false;
    const original = connection.sendMessage;
    connection.sendMessage = function (message) {
      sent.push(message);
      return original.call(this, message);
    };
    const manager = await person('old-manager', 0);
    await grant(manager, `Old firmware ${reader.id}`, 'resources.maintenance.manage');
    const created = await post(manager, `/resources/${resource.id}/maintenances`, {
      startTime: new Date().toISOString(),
      reason: REPORT,
    });
    expect(created.status).toBe(201);
    await signIn(0);
    const lists = sent.filter((message) => message.data.type === AttractapEventType.RESOURCE_LIST);
    expect(lists.length).toBeGreaterThan(0);
    expect(JSON.stringify(lists)).toContain('"isUnderMaintenance":true');
    expect(JSON.stringify(lists)).not.toContain(REPORT);
    expect(JSON.stringify(lists)).not.toContain('maintenanceManagement');
    expect(await labels()).not.toContain(GEAR);

    // Finishing on the web: a client that still sends the former notes is not refused.
    const [active] = await maintenances();
    const finish = `/resources/${resource.id}/maintenances/${active.id}/finish`;
    expect((await post(manager, finish, { notes: 'Bearing replaced' })).status).toBe(201);
  }, 180_000);
});
