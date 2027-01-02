import { INestApplication } from '@nestjs/common';
import { DataSource } from 'typeorm';
import {
  Resource,
  Attractap,
  User,
  NFCCard,
  ResourceIntroduction,
  ResourceIntroductionHistoryItem,
  Project,
  ProjectMember,
  Form,
  FormField,
  FormSubmission,
  ResourceUsage,
  ResourceIntroducer,
} from '@attraccess/database-entities';
import {
  FormFieldType,
  IntroductionHistoryAction,
  ResourceType,
  SupervisionMode,
} from '@attraccess/application-models';
import { SettingsService } from '../settings/settings.service';
import { AttractapGateway } from '../attractap/websockets/websocket.gateway';
import { WebsocketService } from '../attractap/websockets/websocket.service';
import { AttractapEventType, AuthenticatedWebSocket } from '../attractap/websockets/websocket.types';
import { SessionService } from '../users-and-auth/auth/session.service';
import { SupervisionService } from '../resources/supervision/supervision.service';
import { RbacService } from '../users-and-auth/rbac/rbac.service';
import { EnrollmentLimitsService } from '../device-enrollment/enrollment-limits.service';
import { bootstrap } from '../main.bootstrap';
import { existsSync, readFileSync } from 'fs';
import { join } from 'path';
import { DesktopFixture, buildProbe, waitFor } from './desktop-simulator.fixture';
import { withDesktopCleanup } from './desktop-simulator-cleanup';
import { disposeStorage, provisionDatabase } from '../test/desktop-real-api.test-fixture';

const nonProfitLicense =
  'I AM USING THIS SOFTWARE ONLY FOR NON-PROFIT AND COMPLY TO ALL TERMS OF THE LICENSE.md at https://github.com/Attraccess/Attraccess/blob/main/LICENSE.md';

describe('desktop simulator against an isolated real API', () => {
  let app: INestApplication | undefined;
  let db: DataSource;
  let endpoint: string;
  let prefix: string;
  let fixture: DesktopFixture | undefined;
  let reader: Attractap;
  let resource: Resource;

  beforeAll(async () => {
    await buildProbe();
    await provisionDatabase();
    const boot = await bootstrap();
    app = boot.app;
    prefix = `/${boot.globalPrefix}`;
    db = app.get(DataSource);
    const database = (db.options as { url?: string }).url;
    if (!database || database !== process.env.DATABASE_URL) throw new Error('API database is not the isolated one');
    await app.get(SettingsService).updateAppSettings({ licenseKey: nonProfitLicense, defaultLanguage: 'de' });
    await app.listen(0, '127.0.0.1');
    const address = app.getHttpServer().address();
    if (!address || typeof address === 'string') throw new Error('API did not bind TCP');
    endpoint = `http://127.0.0.1:${address.port}`;
  }, 420_000);

  afterEach(async () => {
    await fixture?.dispose();
    fixture = undefined;
    // Virtual cards have stable physical UIDs across fresh profiles. Retire the
    // previous scenario's cards only after its reader has stopped.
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

  function api() {
    if (!app) throw new Error('API has not started');
    return app;
  }

  function desktop() {
    if (!fixture) throw new Error('Desktop fixture has not started');
    return fixture;
  }

  let pairingAdmin: User | undefined;

  /** Approves the code a new reader shows, exactly as an admin does: resolve, then approve. */
  async function approvePairing(code: string): Promise<boolean> {
    if (!pairingAdmin) {
      pairingAdmin = await db.getRepository(User).save({
        username: 'desktop-pairing-admin',
        email: 'desktop-pairing-admin@example.invalid',
        isEmailVerified: true,
        locale: 'de',
      });
      // Approving needs exactly resources.update.
      const rbac = api().get(RbacService);
      const granted = new Set(['resources.update']);
      const role = await rbac.createRole({ name: 'Desktop reader pairing', permissionKeys: [...granted] }, granted, {
        actor: { id: null, authenticationMethod: null },
      });
      await rbac.assignRole(pairingAdmin.id, role.id, granted);
    }
    const token = await api().get(SessionService).createSession(pairingAdmin);
    desktop().diagnostics.remember(token);
    desktop().diagnostics.remember(code);
    const headers = { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' };
    const resolved = await fetch(`${endpoint}${prefix}/attractap/pairings/resolve`, {
      method: 'POST',
      headers,
      body: JSON.stringify({ code }),
    });
    // 404/409: the code already rotated or is ambiguous; the next code is tried.
    if (!resolved.ok) return false;
    const pairing = (await resolved.json()) as { id: string; kind: string; state: string };
    expect(pairing.kind).toBe('touch');
    expect(pairing.state).toBe('waiting');
    const approved = await fetch(`${endpoint}${prefix}/attractap/pairings/${pairing.id}/approve`, {
      method: 'POST',
      headers,
      body: JSON.stringify({ code, mode: 'new', name: 'Desktop simulator' }),
    });
    return approved.ok;
  }

  async function start(scenario: string, pin = '1234') {
    // Every scenario pairs a new reader from 127.0.0.1; the suite needs more than the 10 pairing
    // attempts one address may make in 10 minutes. Each scenario starts with fresh counters, as a
    // separate site would (the limits themselves are covered by enrollment-limits.service.spec.ts).
    Object.assign(api().get(EnrollmentLimitsService), new EnrollmentLimitsService());
    fixture = new DesktopFixture(endpoint, scenario, approvePairing);
    await fixture.start();
    const observed = await fixture.command('inspect');
    expect(observed.authenticated).toBe(true);
    // Paired through one approval; everything after runs inside the TLS 1.3 session.
    expect(observed.paired).toBe(true);
    expect(observed.secureSession).toBe(true);
    expect(observed.networkAvailable).toBe(true);
    expect(observed.devicePin).toBe('0000');
    await fixture.screen('set-pin');
    expect((await fixture.command('edit', { text: pin })).devicePin).toBe(pin);
    reader = await db.getRepository(Attractap).findOneByOrFail({ id: observed.readerId });
    resource = await db.getRepository(Resource).save({ name: `Desktop Mill ${reader.id}`, type: ResourceType.Machine });
    const alternate = await db
      .getRepository(Resource)
      .save({ name: `Desktop Lathe ${reader.id}`, type: ResourceType.Machine });
    reader.resources = [resource, alternate];
    await db.getRepository(Attractap).save(reader);
    await pushWithAck();
    await fixture.screen('resources');
    await fixture.text(resource.name);
    await fixture.snapshot('resource-list');
    await fixture.click(resource.name);
    await fixture.screen('locked');
    return observed;
  }

  /**
   * Waits until a full-screen notice (#2044) is gone. The reader may leave it on its own (the state
   * it was raised in changed), so OK is clicked only while the notice is still up, as the desktop
   * tests' clearStatus() does.
   */
  async function dismissNotice(text: string) {
    await waitFor(async () => {
      const { labels } = await desktop().command('inspect');
      if (!labels.includes(text)) return true;
      // Not requireSuccess: the notice may close between the inspect and the click.
      if (labels.includes('OK')) await desktop().exchange(JSON.stringify({ action: 'click', text: 'OK' }), 'click OK');
      return false;
    }, `the "${text}" notice to close`);
  }

  function socket(): AuthenticatedWebSocket {
    const connections = [...api().get(WebsocketService).sockets.values()].filter((item) => item.readerId === reader.id);
    if (connections.length !== 1)
      throw new Error(`Expected one connection for reader ${reader.id}, got ${connections.length}`);
    return connections[0];
  }

  async function pushWithAck() {
    const connection = socket();
    const original = connection.sendMessage;
    const outcomes: { connectionId: string; messageType: AttractapEventType; result: Promise<boolean> }[] = [];
    connection.sendMessage = function (message) {
      const outcome = original.call(this, message);
      if (message.data.type === AttractapEventType.RESOURCE_LIST)
        outcomes.push({ connectionId: connection.id, messageType: message.data.type, result: outcome });
      return outcome;
    };
    try {
      await api().get(AttractapGateway).sendResourceList(reader.id);
      expect(outcomes.length).toBeGreaterThan(0);
      for (const delivery of outcomes) {
        const acknowledged = await delivery.result;
        desktop().recordDelivery(reader.id, delivery.connectionId, delivery.messageType, acknowledged);
        expect(acknowledged).toBe(true);
      }
    } finally {
      connection.sendMessage = original;
    }
  }

  async function user(name: string, introduced = true) {
    const result = await db.getRepository(User).save({
      username: `${name}-${reader.id}`,
      email: `${name}-${reader.id}@example.invalid`,
      isEmailVerified: true,
      locale: 'de',
    });
    if (introduced) {
      const introduction = await db
        .getRepository(ResourceIntroduction)
        .save({ resourceId: resource.id, receiverUserId: result.id });
      await db.getRepository(ResourceIntroductionHistoryItem).save({
        introductionId: introduction.id,
        action: IntroductionHistoryAction.GRANT,
        performedByUserId: result.id,
      });
    }
    return result;
  }

  async function request(user: User, path: string, body: object, signal = AbortSignal.timeout(40_000)) {
    const token = await api().get(SessionService).createSession(user);
    desktop().diagnostics.remember(token);
    // Authentication and authorization are real; no guard or workflow handler is replaced.
    return fetch(`${endpoint}${prefix}${path}`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
      signal,
    });
  }

  async function enroll(user: User, card = 0) {
    expect((await request(user, '/attractap/readers/enroll-nfc-card', { readerId: reader.id })).status).toBe(201);
    await desktop().screen('enrollment');
    await desktop().present(card);
    await waitFor(
      async () => db.getRepository(NFCCard).exists({ where: { user: { id: user.id }, isActive: true } }),
      'card enrollment',
    );
    const stored = await db.getRepository(NFCCard).findOneOrFail({ where: { user: { id: user.id }, isActive: true } });
    desktop().diagnostics.remember(stored.key);
    // INfc::CARD_KEY_VERSION_ENROLLED in rfid_contract.hpp; application.cpp writes this version.
    expect((await desktop().command('inspect', { card })).keyVersions[stored.keyNo]).toBe(0x01);
    await desktop().text('Karte registriert!');
    await desktop().snapshot(`enrolled-${card}`);
    await desktop().remove(card);
    return stored;
  }

  async function authenticate(card = 0) {
    let observed = await desktop().command('inspect');
    await waitFor(async () => {
      observed = await desktop().command('inspect');
      return observed.screen === 'resources' || observed.screen === 'locked';
    }, 'card entry screen');
    if (observed.screen === 'resources') await desktop().click(resource.name);
    await desktop().screen('locked');
    await desktop().present(card);
    await desktop().screen('details');
    await desktop().text(resource.name);
    await desktop().remove(card);
  }

  it('pairs the reader with one approval, observes ACKs on both sessions and preserves its identity', async () => {
    const original = await start('registration-reconnect', '7391');
    const user1 = await user('reader');
    await enroll(user1);
    await authenticate();
    await desktop().snapshot('resources');
    const connection = socket();
    const recovered = await desktop().command('reconnect');
    expect(recovered.authenticationGeneration).toBeGreaterThan(original.authenticationGeneration);
    expect(recovered.readerId).toBe(reader.id);
    expect(recovered.networkAvailable).toBe(true);
    await waitFor(() => {
      const active = [...api().get(WebsocketService).sockets.values()].filter((item) => item.readerId === reader.id);
      return active.length === 1 && active[0] !== connection;
    }, 'replacement reader connection');
    resource.name = `Recovered Mill ${reader.id}`;
    await db.getRepository(Resource).save(resource);
    await pushWithAck();
    await desktop().text(resource.name);
    await desktop().snapshot('reconnected');
    const readerCount = await db.getRepository(Attractap).count();
    await desktop().stop();
    await desktop().start();
    const restarted = await desktop().command('inspect');
    expect(restarted.devicePin).toBe('7391');
    expect(restarted.readerId).toBe(reader.id);
    expect(await db.getRepository(Attractap).count()).toBe(readerCount);
    await desktop().screen('resources');
    await desktop().click(resource.name);
    await authenticate();
    expect(socket().state.verifiedUserId).toBe(user1.id);
    const diagnostics = readFileSync(join(desktop().screenshots, 'observations.ndjson'), 'utf8');
    for (const line of diagnostics.trim().split('\n')) expect(JSON.parse(line)).not.toHaveProperty('devicePin');
    expect(diagnostics).not.toContain('7391');
  }, 90_000);

  it('removing the pairing ends the session, and the reader pairs again with a new key', async () => {
    await start('pairing-removed');
    const removed = reader;
    const readers = await db.getRepository(Attractap).count();
    expect((await request(pairingAdmin as User, `/attractap/readers/${removed.id}/revoke`, {})).ok).toBe(true);
    // The server says so inside the authenticated session; the reader starts over on its own
    // (after its reconnect back-off).
    await waitFor(
      async () => (await desktop().command('inspect')).screen === 'pending-approval',
      'pairing removed screen',
      45_000,
    );
    await desktop().text('Kopplung entfernt');
    await desktop().snapshot('pairing-removed');
    expect((await desktop().command('inspect')).paired).toBe(false);

    let code = '';
    await waitFor(
      async () => {
        code = await desktop().pendingCode(code);
        return approvePairing(code);
      },
      'approval of the new request',
      60_000,
    );
    await waitFor(async () => {
      const observed = await desktop().command('inspect');
      return observed.paired && observed.secureSession && observed.authenticated;
    }, 'second pairing');
    const repaired = await desktop().command('inspect');
    // A new record ("new" mode); the removed record stays revoked.
    expect(repaired.readerId).not.toBe(removed.id);
    expect(await db.getRepository(Attractap).count()).toBe(readers + 1);
    expect((await db.getRepository(Attractap).findOneByOrFail({ id: removed.id })).pairingState).not.toBe('paired');

    // And a new key: the credential history (as the admin API reports it) names different keys.
    const history = async (readerId: number) => {
      const token = await api()
        .get(SessionService)
        .createSession(pairingAdmin as User);
      desktop().diagnostics.remember(token);
      const response = await fetch(`${endpoint}${prefix}/attractap/readers/${readerId}/credentials`, {
        headers: { Authorization: `Bearer ${token}` },
      });
      expect(response.status).toBe(200);
      return (await response.json()) as Array<{ keyFingerprint: string; state: string }>;
    };
    const removedHistory = await history(removed.id);
    const repairedHistory = await history(repaired.readerId);
    const removedKey = removedHistory.find((event) => event.state === 'paired')?.keyFingerprint;
    const repairedKey = repairedHistory.find((event) => event.state === 'paired')?.keyFingerprint;
    expect(removedHistory.map((event) => event.state)).toEqual(['revoked', 'paired']);
    expect(removedHistory.every((event) => event.keyFingerprint === removedKey)).toBe(true);
    expect(removedKey).toBeTruthy();
    expect(repairedKey).toBeTruthy();
    expect(repairedKey).not.toBe(removedKey);
  }, 120_000);

  it('enrolls cards, rejects unknown and incorrect keys, and recovers from write failure and removal', async () => {
    await start('cards');
    await desktop().present(3);
    // Unknown, inactive and unverifiable cards all get the same notice (firmware rejectedCard).
    await desktop().text('Anmeldung fehlgeschlagen');
    await desktop().snapshot('unknown-card');
    await dismissNotice('Anmeldung fehlgeschlagen');
    await desktop().screen('locked');
    expect(await db.getRepository(ResourceUsage).countBy({ resourceId: resource.id })).toBe(0);
    await desktop().remove(3);
    const owner = await user('card-owner');
    const card = await enroll(owner);
    await desktop().screen('locked');
    await desktop().command('corrupt-key', { card: 0, slot: card.keyNo });
    await desktop().authenticationFailure();
    expect(await db.getRepository(ResourceUsage).countBy({ resourceId: resource.id })).toBe(0);
    await desktop().snapshot('incorrect-key');
    await dismissNotice('Anmeldung fehlgeschlagen');
    await desktop().remove();
    await desktop().command('corrupt-key', { card: 0, slot: card.keyNo });
    await authenticate();
    await desktop().click('Abmelden');
    // The server only records a card after the card proved the new key. A refused write and a card
    // pulled out mid-write both leave nothing behind and say why.
    for (const [index, fault, message] of [
      [1, 'write', 'Karte nicht bestätigt, bitte erneut auflegen'],
      [2, 'removeOnWrite', 'Karte zu früh entfernt'],
    ] as const) {
      const candidate = await user(`failed-${index}`);
      await desktop().command('faults', { card: index, [fault]: true });
      expect((await request(candidate, '/attractap/readers/enroll-nfc-card', { readerId: reader.id })).status).toBe(
        201,
      );
      await desktop().screen('enrollment');
      await desktop().present(index);
      await desktop().text(message);
      expect(await db.getRepository(NFCCard).count({ where: { user: { id: candidate.id }, isActive: true } })).toBe(0);
      if (fault === 'removeOnWrite') expect((await desktop().command('inspect')).removedOnWrite).toBe(true);
      await desktop().snapshot(`failed-enrollment-${index}`);
      await desktop().remove(index);
      await desktop().command('faults', { card: index });
      await desktop().text('Karte an den Attractap halten');
      await desktop().present(index);
      await desktop().text('Karte registriert!');
      await waitFor(
        () => db.getRepository(NFCCard).exists({ where: { user: { id: candidate.id }, isActive: true } }),
        'recovered enrollment',
      );
      const recovered = await db.getRepository(NFCCard).findOneOrFail({
        where: { user: { id: candidate.id }, isActive: true },
      });
      desktop().diagnostics.remember(recovered.key);
      expect((await desktop().command('inspect', { card: index })).keyVersions[recovered.keyNo]).toBe(0x01);
      await desktop().remove(index);
      await authenticate(index);
      await desktop().click('Abmelden');
    }
    expect(await db.getRepository(ResourceUsage).countBy({ resourceId: resource.id })).toBe(0);
  }, 120_000);

  it('starts and ends a project session only after required forms, including server rejection and correction', async () => {
    await start('sessions-forms');
    const owner = await user('operator');
    const projectOwner = await user('project-owner');
    const project = await db.getRepository(Project).save({ name: `Desktop Project ${reader.id}`, owner: projectOwner });
    await db.getRepository(ProjectMember).save({ userId: owner.id, projectId: project.id });
    const form = await db.getRepository(Form).save({
      name: 'Safety check',
      resourceId: resource.id,
      isRequiredOnResourceUsageStart: true,
      isRequiredOnResourceUsageEnd: true,
    });
    const text = await db
      .getRepository(FormField)
      .save({ formId: form.id, name: 'Work note', type: FormFieldType.TEXT, isRequired: true, position: 0 });
    const choice = await db.getRepository(FormField).save({
      formId: form.id,
      name: 'Material',
      type: FormFieldType.SELECT,
      isRequired: true,
      options: ['Wood', 'Metal'],
      position: 1,
    });
    await enroll(owner);
    await authenticate();
    await desktop().click('Projekt');
    await desktop().click(project.name);
    await desktop().text(project.name);
    await desktop().snapshot('project-selected');
    await desktop().click('Ressource verwenden');
    await desktop().text('Work note *');
    await desktop().click('Weiter');
    await desktop().text('Bitte markierte Felder ausfüllen.');
    expect(await db.getRepository(ResourceUsage).countBy({ resourceId: resource.id })).toBe(0);
    await desktop().snapshot('required-start-form');
    await desktop().click('Antippen zum Eingeben');
    await desktop().command('edit', { text: 'Prototype' });
    await desktop().click('Weiter');
    await desktop().text('Material *');
    await desktop().click('Wood');
    // The client has the original option list. Changing the real server's
    // constraint makes the next submission fail validation at the actual handler.
    await db.getRepository(FormField).update(choice.id, { options: ['Metal'] });
    await desktop().click('Absenden');
    await desktop().text('Bitte Eingabe korrigieren.');
    expect(await db.getRepository(ResourceUsage).countBy({ resourceId: resource.id })).toBe(0);
    await desktop().snapshot('server-rejected-form');
    await desktop().click('Metal');
    await desktop().click('Absenden');
    await waitFor(
      () =>
        db
          .getRepository(ResourceUsage)
          .exists({ where: { resourceId: resource.id, userId: owner.id, projectId: project.id } }),
      'project usage start',
    );
    const usage = await db.getRepository(ResourceUsage).findOneByOrFail({ resourceId: resource.id, userId: owner.id });
    expect(usage.endTime).toBeNull();
    expect(socket().state.verifiedUserId).toBe(owner.id);
    const persistedReader = await db
      .getRepository(Attractap)
      .findOneOrFail({ where: { id: reader.id }, relations: { resources: true } });
    expect(persistedReader.resources.map((item) => item.id)).toContain(usage.resourceId);
    await desktop().text('Sitzung beenden');
    await desktop().snapshot('project-session');
    await desktop().click('Sitzung beenden');
    await desktop().click('Maschine ist in Ordnung');
    await desktop().text('Work note *');
    await desktop().click('Weiter');
    await desktop().text('Bitte markierte Felder ausfüllen.');
    expect((await db.getRepository(ResourceUsage).findOneByOrFail({ id: usage.id })).endTime).toBeNull();
    await desktop().snapshot('required-end-form');
    await desktop().click('Antippen zum Eingeben');
    await desktop().command('edit', { text: 'Finished' });
    await desktop().click('Weiter');
    await desktop().click('Metal');
    await desktop().click('Absenden');
    await waitFor(
      async () => Boolean((await db.getRepository(ResourceUsage).findOneByOrFail({ id: usage.id })).endTime),
      'usage end',
    );
    const submissions = await db.getRepository(FormSubmission).findBy({ resourceUsageId: usage.id });
    expect(submissions).toHaveLength(2);
    expect(submissions.map((submission) => submission.action).sort()).toEqual(['end', 'start']);
    for (const submission of submissions) {
      expect(submission.userId).toBe(owner.id);
      expect(submission.formId).toBe(form.id);
      expect(submission.data[String(text.id)].value).toBe(submission.action === 'start' ? 'Prototype' : 'Finished');
      expect(submission.data[String(choice.id)].value).toBe('Metal');
    }
  }, 120_000);

  it('names the limits of a refused number and drops an optional answer removed after going back', async () => {
    await start('number-limits');
    const owner = await user('operator');
    const form = await db.getRepository(Form).save({
      name: 'Meter',
      resourceId: resource.id,
      isRequiredOnResourceUsageStart: true,
    });
    const note = await db.getRepository(FormField).save({
      formId: form.id,
      name: 'Note',
      type: FormFieldType.TEXT,
      isRequired: false,
      position: 0,
    });
    const hours = await db.getRepository(FormField).save({
      formId: form.id,
      name: 'Hours',
      type: FormFieldType.NUMBER,
      isRequired: true,
      options: { min: -2.5, max: 10 },
      position: 1,
    });
    await enroll(owner);
    await authenticate();
    await desktop().click('Ressource verwenden');
    await desktop().text('Note');
    await desktop().click('Antippen zum Eingeben');
    await desktop().command('edit', { text: 'Prototype' });
    await desktop().click('Weiter');
    await desktop().text('Hours *');
    await desktop().click('Zurück');
    await desktop().click('Prototype');
    await desktop().command('edit', { text: '' });
    await desktop().click('Weiter');
    await desktop().text('Hours *');
    let shown = 'Antippen zum Eingeben';
    for (const [typed, reason] of [
      ['11', 'Bitte eine Zahl von -2.5 bis 10 eingeben'],
      ['-3', 'Bitte eine Zahl von -2.5 bis 10 eingeben'],
      ['-', 'Bitte eine gültige Zahl eingeben'],
    ]) {
      await desktop().click(shown);
      await desktop().command('edit', { text: typed });
      await desktop().click('Absenden');
      await desktop().text(reason);
      shown = typed;
    }
    expect(await db.getRepository(ResourceUsage).countBy({ resourceId: resource.id })).toBe(0);
    await desktop().click(shown);
    await desktop().command('edit', { text: '-1.2345' });
    await desktop().click('Absenden');
    await waitFor(() => db.getRepository(FormSubmission).exists({ where: { formId: form.id } }), 'form submission');
    const [submission] = await db.getRepository(FormSubmission).findBy({ formId: form.id });
    expect(
      await db.getRepository(ResourceUsage).exists({
        where: { id: submission.resourceUsageId, resourceId: resource.id, userId: owner.id },
      }),
    ).toBe(true);
    expect(submission.data[String(hours.id)].value).toBe('-1.2345');
    expect(submission.data).not.toHaveProperty(String(note.id));
  }, 120_000);

  it('searches the operator projects across pages with access and archive filters applied', async () => {
    await start('project-search');
    const operator = await user('searcher');
    const stranger = await user('stranger', false);
    const projects = db.getRepository(Project);
    for (const index of [1, 2, 3, 4]) await projects.save({ name: `Laser ${reader.id} ${index}`, owner: operator });
    const shared = await projects.save({ name: `Laser ${reader.id} Shared`, owner: stranger });
    await db.getRepository(ProjectMember).save({ userId: operator.id, projectId: shared.id });
    await projects.save({ name: `Laser ${reader.id} Archived`, owner: operator, archivedAt: new Date() });
    await projects.save({ name: `Laser ${reader.id} Foreign`, owner: stranger });
    await projects.save({ name: `Woodwork ${reader.id}`, owner: operator });
    await enroll(operator);
    await authenticate();
    await desktop().click('Projekt');
    await desktop().click('Projekte suchen');
    await desktop().command('edit', { text: ' LASER ' });
    await desktop().text(`Laser ${reader.id} 4`);
    await desktop().text('Seite 1 von 2');
    await desktop().snapshot('project-search-results');
    await desktop().click('Weiter');
    await desktop().text(`Laser ${reader.id} Shared`);
    await desktop().text('Seite 2 von 2');
    const labels = (await desktop().command('inspect')).labels;
    expect(labels.filter((label) => label.startsWith(`Laser ${reader.id}`))).toEqual([`Laser ${reader.id} Shared`]);

    await desktop().click('LASER');
    await desktop().command('edit', { text: 'no such project' });
    await desktop().text('Keine passenden Projekte gefunden');
    await desktop().snapshot('project-search-empty');
    await desktop().click('Zurücksetzen');
    await desktop().text('Projekte suchen');
    await desktop().text(`Laser ${reader.id} 1`);
    await desktop().text('Seite 1 von 2');

    await desktop().click('Projekte suchen');
    await desktop().command('edit', { text: 'wood' });
    await desktop().click(`Woodwork ${reader.id}`);
    await desktop().screen('details');
    await desktop().text(`Woodwork ${reader.id}`);
  }, 120_000);

  it.each(['approval', 'http-abort', 'reader-disconnect'] as const)(
    'handles web supervision %s',
    async (outcomeType) => {
      await start('supervision');
      const supervisor = await user('supervisor');
      const requester = await user('requester', false);
      await db.getRepository(ResourceIntroducer).save({ resourceId: resource.id, userId: supervisor.id });
      await db.getRepository(Resource).update(resource.id, { supervisionMode: SupervisionMode.SUPERVISION_ALLOWED });
      await enroll(supervisor);
      await desktop().screen('locked');
      let settled = false;
      const controller = new AbortController();
      const pending = request(
        requester,
        `/resources/${resource.id}/usage/supervision/request`,
        { readerId: reader.id },
        AbortSignal.any([controller.signal, AbortSignal.timeout(40_000)]),
      ).then(
        (response) => {
          settled = true;
          return { response, error: undefined };
        },
        (error: unknown) => {
          settled = true;
          return { response: undefined, error };
        },
      );
      try {
        await desktop().screen('supervision');
        expect(settled).toBe(false);
        const requests = await api().get(SupervisionService).listPendingForSupervisor(supervisor.id);
        expect(requests).toHaveLength(1);
        expect(requests[0]).toMatchObject({ resourceId: resource.id, requesterUserId: requester.id });
        expect(await db.getRepository(ResourceUsage).countBy({ resourceId: resource.id })).toBe(0);
        await desktop().snapshot('supervision-request');
        if (outcomeType !== 'approval') {
          if (outcomeType === 'http-abort') {
            const connection = socket();
            const original = connection.sendMessage;
            const cancellations: { payload: unknown; result: Promise<boolean> }[] = [];
            connection.sendMessage = function (message) {
              const delivery = original.call(this, message);
              if (message.data.type === AttractapEventType.SUPERVISION_RESOLVED) {
                cancellations.push({ payload: message.data.payload, result: delivery });
              }
              return delivery;
            };
            try {
              controller.abort(new Error('Injected supervision request failure'));
              expect((await pending).error).toBeDefined();
              // The error belongs to no button or screen of the reader: it is only logged.
              await desktop().screen('resources');
              const cancelled = await desktop().command('inspect');
              expect(cancelled.labels).not.toContain('Aufsichts-Karte auflegen');
              await desktop().snapshot('supervision-cancelled');
              expect(cancellations).toHaveLength(1);
              expect(cancellations[0].payload).toMatchObject({ success: false, resourceId: resource.id });
              const acknowledged = await cancellations[0].result;
              desktop().recordDelivery(reader.id, connection.id, AttractapEventType.SUPERVISION_RESOLVED, acknowledged);
              expect(acknowledged).toBe(true);
              expect(connection.state.supervisionFlow).toBeNull();
            } finally {
              connection.sendMessage = original;
            }
          } else {
            const root = desktop().root;
            await desktop().dispose();
            expect(existsSync(root)).toBe(false);
            const outcome = await pending;
            expect(outcome.response?.status).toBe(408);
          }
          await waitFor(
            async () => (await api().get(SupervisionService).listPendingForSupervisor(supervisor.id)).length === 0,
            `backend supervision cancellation after ${outcomeType}`,
          );
          if (outcomeType === 'http-abort') {
            // The reader stays connected: HTTP cancellation must clean up on its own.
            expect((await desktop().command('inspect')).authenticated).toBe(true);
            expect(socket().readerId).toBe(reader.id);
          }
          expect(await db.getRepository(ResourceUsage).countBy({ resourceId: resource.id })).toBe(0);
          expect(settled).toBe(true);
          return;
        }
        await desktop().present(3);
        await desktop().text('Karte nicht gefunden');
        expect(settled).toBe(false);
        expect(await db.getRepository(ResourceUsage).countBy({ resourceId: resource.id })).toBe(0);
        await desktop().remove(3);
        await desktop().present();
        const outcome = await pending;
        if (!outcome.response) throw outcome.error;
        const response = outcome.response;
        expect(response.status).toBe(201);
        const approved = await response.json();
        const usage = await db.getRepository(ResourceUsage).findOneByOrFail({ id: approved.id });
        expect(usage.userId).toBe(requester.id);
        expect(usage.supervisorUserId).toBe(supervisor.id);
        expect(usage.resourceId).toBe(resource.id);
        expect(usage.endTime).toBeNull();
        await desktop().text('Freigegeben!');
        const confirmation = await desktop().command('inspect');
        expect(confirmation.labels).toContain('Aufsicht bestätigt');
        expect(confirmation.labels).not.toContain('Aufsichts-Karte auflegen');
        await desktop().snapshot('supervision-approved');
      } finally {
        // Always consume the bounded HTTP request, including if a screen assertion fails.
        try {
          if (outcomeType === 'approval') await desktop().remove();
        } finally {
          controller.abort();
          await pending;
        }
      }
    },
    60_000,
  );

  it('cleans up after failed startup and a failing scenario assertion', async () => {
    const failed = new DesktopFixture('invalid-endpoint', 'startup-failure');
    try {
      await expect(failed.start()).rejects.toThrow();
    } finally {
      await failed.dispose();
    }
    expect(existsSync(failed.root)).toBe(false);
    await start('assertion-cleanup');
    const ownedRoot = desktop().root;
    await expect(
      (async () => {
        try {
          const observed = await desktop().command('inspect');
          expect(observed.readerId).toBe(-1); // Deliberate scenario assertion failure.
        } finally {
          await desktop().dispose();
        }
      })(),
    ).rejects.toThrow();
    expect(existsSync(ownedRoot)).toBe(false);
  }, 30_000);

  it('rejects malformed commands, unsafe captures, invalid indices and bounded waits without stopping', async () => {
    await start('control-failures');
    for (const input of [
      '{',
      '{}',
      '{"action":"unknown"}',
      '{"action":"present","card":-1}',
      '{"action":"corrupt-key","slot":6}',
      '{"action":"snapshot","text":"../escape"}',
      '{"action":"faults","write":"yes"}',
      ' '.repeat(4097),
    ]) {
      expect((await desktop().exchange(input, 'malformed command')).ok).toBe(false);
    }
    expect(
      (await desktop().exchange('{"action":"wait-text","text":"never displayed"}', 'bounded missing text')).ok,
    ).toBe(false);
    expect((await desktop().command('inspect')).authenticated).toBe(true);
  }, 45_000);
});
