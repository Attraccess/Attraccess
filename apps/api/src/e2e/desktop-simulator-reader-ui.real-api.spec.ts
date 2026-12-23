import { INestApplication } from '@nestjs/common';
import { DataSource } from 'typeorm';
import {
  Attractap,
  NFCCard,
  Resource,
  ResourceBillingConfiguration,
  ResourceIntroduction,
  ResourceIntroductionHistoryItem,
  ResourceUsage,
  User,
} from '@attraccess/database-entities';
import { BillingTransactionStatus, IntroductionHistoryAction, ResourceType } from '@attraccess/application-models';
import type { NoScreenPolicy } from '@attraccess/plugins-backend-sdk';
import { BillingService } from '../billing/charges/billing.service';
import { SumUpService } from '../billing/sumup/sumup.service';
import type { SumUpReaderDto } from '../billing/dto/sumup/sumup-reader.dto';
import { SettingsService } from '../settings/settings.service';
import { AttractapGateway } from '../attractap/websockets/websocket.gateway';
import { WebsocketService } from '../attractap/websockets/websocket.service';
import { AttractapSessionHandler } from '../attractap/websockets/handlers/session/session.handler';
import { AttractapEvent, AttractapEventType, AuthenticatedWebSocket } from '../attractap/websockets/websocket.types';
import { SessionService } from '../users-and-auth/auth/session.service';
import { RbacService } from '../users-and-auth/rbac/rbac.service';
import { EnrollmentLimitsService } from '../device-enrollment/enrollment-limits.service';
import { ReaderUiSettingsService } from '../plugin-system/reader-ui/reader-ui-settings.service';
import { ReaderUiRegistry } from '../plugin-system/reader-ui/reader-ui.registry';
import { UiSlotService } from '../attractap/websockets/handlers/ui/ui-slot.service';
import { LicenseService } from '../license/license.service';
import { bootstrap } from '../main.bootstrap';
import { DesktopFixture, buildProbe, waitFor } from './desktop-simulator.fixture';
import { withDesktopCleanup } from './desktop-simulator-cleanup';
import { disposeStorage, provisionDatabase } from '../test/desktop-real-api.test-fixture';
import { TestReaderUiScenario, registerTestReaderUi } from '../test/reader-ui-test-hooks.test-fixture';

// ATT-1187: pre-start hooks, steps and slots through the real API and the real desktop simulator.
// Plugins stay disabled; an in-process provider stands in for one. The simulator is a touch reader, so
// "old firmware" and "Lite" are the stored capabilities the server decides on, not a different binary.
const nonProfitLicense =
  'I AM USING THIS SOFTWARE ONLY FOR NON-PROFIT AND COMPLY TO ALL TERMS OF THE LICENSE.md at https://github.com/Attraccess/Attraccess/blob/main/LICENSE.md';
const CONFIRM = {
  decision: 'confirm' as const,
  confirmation: { stepKey: 'booked', title: 'Reserviert ab 14:00', body: 'Trotzdem starten?' },
};

describe('reader UI against an isolated real API and the desktop simulator', () => {
  let app: INestApplication;
  let db: DataSource;
  let endpoint: string;
  let prefix: string;
  let fixture: DesktopFixture | undefined;
  let reader: Attractap;
  let resource: Resource;
  let admin: User;
  let operator: User;
  let hook: ReturnType<typeof registerTestReaderUi> | undefined;
  let sent: AttractapEvent[] = [];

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
    hook?.unregister();
    hook = undefined;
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

  async function approve(code: string): Promise<boolean> {
    if (!admin) {
      admin = await db.getRepository(User).save({
        username: 'reader-ui-admin',
        email: 'reader-ui-admin@example.invalid',
        isEmailVerified: true,
        locale: 'de',
      });
      const rbac = app.get(RbacService);
      const granted = new Set(['resources.update']);
      const role = await rbac.createRole({ name: 'Reader UI pairing', permissionKeys: [...granted] }, granted, {
        actor: { id: null, authenticationMethod: null },
      });
      await rbac.assignRole(admin.id, role.id, granted);
    }
    const token = await app.get(SessionService).createSession(admin);
    desktop().diagnostics.remember(token);
    const headers = { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' };
    const resolved = await fetch(`${endpoint}${prefix}/attractap/pairings/resolve`, {
      method: 'POST',
      headers,
      body: JSON.stringify({ code }),
    });
    if (!resolved.ok) return false;
    const pairing = (await resolved.json()) as { id: string };
    const approved = await fetch(`${endpoint}${prefix}/attractap/pairings/${pairing.id}/approve`, {
      method: 'POST',
      headers,
      body: JSON.stringify({ code, mode: 'new', name: 'Reader UI simulator' }),
    });
    return approved.ok;
  }

  function socket(): AuthenticatedWebSocket {
    const found = [...app.get(WebsocketService).sockets.values()].filter((item) => item.readerId === reader.id);
    if (found.length !== 1) throw new Error(`Expected one connection for reader ${reader.id}, got ${found.length}`);
    return found[0];
  }

  /** Records every message the server sends to the reader from now on. */
  function recordSent() {
    sent = [];
    const connection = socket();
    const original = connection.sendMessage;
    connection.sendMessage = function (message) {
      sent.push(message);
      return original.call(this, message);
    };
  }
  const sentOf = (type: AttractapEventType) => sent.filter((message) => message.data.type === type);

  /** Pairs a simulator, gives it a resource and a signed-in operator with an enrolled card, and ends on the details screen. */
  async function signedIn(scenario: string, setup?: () => Promise<void>) {
    Object.assign(app.get(EnrollmentLimitsService), new EnrollmentLimitsService());
    fixture = new DesktopFixture(endpoint, scenario, approve);
    await fixture.start();
    const observed = await desktop().command('inspect');
    await desktop().screen('set-pin');
    await desktop().command('edit', { text: '1234' });
    reader = await db.getRepository(Attractap).findOneByOrFail({ id: observed.readerId });
    resource = await db.getRepository(Resource).save({ name: `UI Mill ${reader.id}`, type: ResourceType.Machine });
    reader.resources = [resource];
    await db.getRepository(Attractap).save(reader);
    operator = await db.getRepository(User).save({
      username: `ui-operator-${reader.id}`,
      email: `ui-operator-${reader.id}@example.invalid`,
      isEmailVerified: true,
      locale: 'de',
    });
    const introduction = await db
      .getRepository(ResourceIntroduction)
      .save({ resourceId: resource.id, receiverUserId: operator.id });
    await db.getRepository(ResourceIntroductionHistoryItem).save({
      introductionId: introduction.id,
      action: IntroductionHistoryAction.GRANT,
      performedByUserId: operator.id,
    });
    await setup?.();
    await app.get(AttractapGateway).sendResourceList(reader.id);
    await desktop().text(resource.name);
    await desktop().click(resource.name);
    await desktop().screen('locked');
    const token = await app.get(SessionService).createSession(operator);
    desktop().diagnostics.remember(token);
    const enrolled = await fetch(`${endpoint}${prefix}/attractap/readers/enroll-nfc-card`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ readerId: reader.id }),
    });
    expect(enrolled.status).toBe(201);
    await desktop().screen('enrollment');
    await desktop().present(0);
    await waitFor(
      () => db.getRepository(NFCCard).exists({ where: { user: { id: operator.id }, isActive: true } }),
      'card enrollment',
    );
    await desktop().remove(0);
    await desktop().screen('locked');
    await desktop().present(0);
    await desktop().screen('details');
    await desktop().remove(0);
  }

  const usages = () => db.getRepository(ResourceUsage).countBy({ resourceId: resource.id });
  const useHook = (scenario: TestReaderUiScenario) => (hook = registerTestReaderUi(app, scenario));
  const storeCapabilities = async (ui: Record<string, unknown> | null) => {
    const current = await db.getRepository(Attractap).findOneByOrFail({ id: reader.id });
    current.firmware.capabilities.ui = ui;
    await db.getRepository(Attractap).save(current);
    // The server decides on what the open connection announced; the stored copy only covers the time before that.
    const live = socket().state.uiSlots;
    if (live) live.capabilities = ui as typeof live.capabilities;
  };

  it('allow starts the session with no extra step', async () => {
    await signedIn('reader-ui-allow');
    useHook({ preStartHook: () => ({ decision: 'allow' }) });
    recordSent();
    await desktop().click('Ressource verwenden');
    await waitFor(async () => (await usages()) === 1, 'usage start');
    expect(sentOf(AttractapEventType.UI_STEP_REQUEST)).toHaveLength(0);
  }, 120_000);

  it('confirm holds the start, asks on the reader, and starts only after the answer', async () => {
    await signedIn('reader-ui-confirm');
    const asked: string[][] = [];
    useHook({
      preStartHook: (ctx) => {
        asked.push(ctx.confirmedStepKeys);
        return ctx.confirmedStepKeys.includes('booked') ? { decision: 'allow' } : CONFIRM;
      },
    });
    recordSent();
    await desktop().click('Ressource verwenden');
    await desktop().text('Reserviert ab 14:00');
    expect(await usages()).toBe(0);
    await desktop().snapshot('plugin-confirm-step');
    await desktop().click('Start');
    await waitFor(async () => (await usages()) === 1, 'usage start after confirm');
    expect(asked).toEqual([[], ['booked']]);
    expect(sentOf(AttractapEventType.UI_STEP_REQUEST)).toHaveLength(1);
  }, 120_000);

  it('cancel starts nothing, and a late retry with the old stepId is rejected', async () => {
    await signedIn('reader-ui-cancel');
    useHook({ preStartHook: () => CONFIRM });
    recordSent();
    await desktop().click('Ressource verwenden');
    await desktop().text('Reserviert ab 14:00');
    const step = sentOf(AttractapEventType.UI_STEP_REQUEST)[0].data.payload as { stepId: string; requestId: number };
    await desktop().click('Abbrechen');
    await new Promise((resolve) => setTimeout(resolve, 500));
    expect(await usages()).toBe(0);
    // The reader cannot retry any more; a late START carrying the cancelled step must fail.
    const replies: AttractapEvent[] = [];
    const connection = socket();
    const original = connection.sendMessage;
    connection.sendMessage = function (message) {
      replies.push(message);
      return original.call(this, message);
    };
    await app.get(AttractapSessionHandler).handleStartResourceUsageSession(connection, {
      type: AttractapEventType.START_RESOURCE_USAGE_SESSION,
      payload: { requestId: step.requestId + 1000, resourceId: resource.id, stepId: step.stepId },
    } as AttractapEvent['data']);
    const reply = replies.find((message) => message.data.type === AttractapEventType.START_RESOURCE_USAGE_SESSION);
    const payload = reply?.data.payload as { error?: string; reason?: { code?: string } };
    expect(payload.error).toBe('START_BLOCKED');
    expect(['STEP_EXPIRED', 'STEP_UNKNOWN']).toContain(payload.reason?.code);
    expect(await usages()).toBe(0);
  }, 120_000);

  it('block shows the plugin reason and starts nothing', async () => {
    await signedIn('reader-ui-block');
    useHook({
      preStartHook: () => ({
        decision: 'block',
        reason: { code: 'RESERVED', title: 'Reserviert', body: 'Bis 16:00 von Anna M.' },
      }),
    });
    await desktop().click('Ressource verwenden');
    await desktop().text('Bis 16:00 von Anna M.');
    await desktop().snapshot('plugin-block-reason');
    expect(await usages()).toBe(0);
  }, 120_000);

  it('translates the step text to Latin-1 before it reaches the reader', async () => {
    await signedIn('reader-ui-latin1');
    useHook({
      preStartHook: () => ({
        decision: 'confirm',
        confirmation: { stepKey: 'l', title: 'Zażółć — „gut“', body: 'Ž …' },
      }),
    });
    recordSent();
    await desktop().click('Ressource verwenden');
    await desktop().text('Zaz\u00F3lc - "gut"');
    const step = sentOf(AttractapEventType.UI_STEP_REQUEST)[0].data.payload as { title: string; body: string };
    expect(step.title).toBe('Zaz\u00F3lc - "gut"');
    expect(step.body).toBe('Z ...');
  }, 120_000);

  it('old firmware without ui gets no UI messages and the confirm falls back to a block', async () => {
    await signedIn('reader-ui-old-firmware', async () => undefined);
    await storeCapabilities(null);
    useHook({ preStartHook: () => CONFIRM });
    recordSent();
    await desktop().click('Ressource verwenden');
    await waitFor(
      () => sent.some((message) => message.data.type === AttractapEventType.START_RESOURCE_USAGE_SESSION),
      'a start reply',
    );
    await new Promise((resolve) => setTimeout(resolve, 1000));
    expect(sentOf(AttractapEventType.UI_STEP_REQUEST)).toHaveLength(0);
    expect(await usages()).toBe(0);
    const reply = sent.find((message) => message.data.type === AttractapEventType.START_RESOURCE_USAGE_SESSION);
    expect(reply?.data.payload).toMatchObject({ error: 'START_BLOCKED', reason: { code: 'CONFIRMATION_REQUIRED' } });
  }, 120_000);

  describe.each<[NoScreenPolicy]>([['block'], ['card-confirm'], ['allow-with-warning']])(
    'a reader without a screen under the %s policy',
    (policy) => {
      it('applies the policy the server stores for the resource', async () => {
        await signedIn(`reader-ui-lite-${policy}`);
        await storeCapabilities({
          schemaVersion: 1,
          components: [],
          slots: [],
          steps: policy === 'card-confirm' ? ['card-confirm'] : [],
          maxPayloadBytes: 0,
          maxNodes: 0,
          maxDepth: 0,
          maxLiveNodes: 0,
          display: null,
          input: { touch: false, buttons: 0, cardHold: true },
          feedback: { leds: true, beeper: true },
          charset: 'latin1',
          images: false,
        });
        await app
          .get(ReaderUiSettingsService)
          .setResource(resource.id, { noScreenPolicy: policy, plugins: [] }, { id: admin.id });
        useHook({ preStartHook: () => CONFIRM });
        recordSent();
        await desktop().click('Ressource verwenden');
        if (policy === 'allow-with-warning') {
          await waitFor(async () => (await usages()) === 1, 'usage start with warning');
          return;
        }
        await waitFor(() => sent.length > 0, 'a reply');
        await new Promise((resolve) => setTimeout(resolve, 800));
        expect(await usages()).toBe(0);
        if (policy === 'card-confirm') {
          expect((sentOf(AttractapEventType.UI_STEP_REQUEST)[0].data.payload as { kind: string }).kind).toBe(
            'card-confirm',
          );
        } else {
          expect(sentOf(AttractapEventType.UI_STEP_REQUEST)).toHaveLength(0);
        }
      }, 120_000);
    },
  );

  it('a plugin button opens a screen, a tap there reaches the plugin, and closing shows its notice', async () => {
    await signedIn('reader-ui-plugin-screen');
    const taps: unknown[] = [];
    useHook({
      readerUi: {
        getSlotContributions: (ctx) =>
          ctx.userId === undefined
            ? []
            : [
                {
                  slotId: 'resource.details.actions',
                  key: 'material',
                  tree: { t: 'button', id: 'material', text: 'Material nehmen', variant: 'auto' },
                },
              ],
        onAction: (ctx) => {
          taps.push([ctx.userId, ctx.resourceId, ctx.actionId, ctx.value, ctx.screen?.state]);
          if (ctx.actionId === 'take')
            return { close: true, notice: { text: 'Auf dein Konto gebucht', tone: 'success' } };
          return {
            screen: {
              key: 'amount',
              title: 'Wie viel?',
              body: { t: 'row', c: [{ t: 'button', id: 'take', value: 5, text: '5 Platten', variant: 'secondary' }] },
              state: { step: 1 },
            },
          };
        },
      },
    });
    app.get(ReaderUiRegistry).invalidate('test-hooks', { readerId: reader.id });
    await desktop().text('Material nehmen');
    await desktop().click('Material nehmen');
    await desktop().text('Wie viel?');
    await desktop().snapshot('plugin-screen');
    await desktop().click('5 Platten');
    await desktop().text('Auf dein Konto gebucht');
    await desktop().text('Ressource verwenden');
    expect(taps).toEqual([
      [operator.id, resource.id, 'material', undefined, undefined],
      [operator.id, resource.id, 'take', 5, { step: 1 }],
    ]);
  }, 120_000);

  it('does not bring back a slot that expired while the reader was disconnected', async () => {
    await signedIn('reader-ui-slot-expiry');
    const readerConnected = () =>
      [...app.get(WebsocketService).sockets.values()].some((item) => item.readerId === reader.id);
    // The provider keeps returning the contribution after expiresAt: only server-side expiry can hide it.
    const expiresAt = new Date(Date.now() + 8_000);
    useHook({
      readerUi: {
        getSlotContributions: () => [
          { slotId: 'resourceList.row.status', key: 'free', tree: { t: 'badge', text: 'Frei bis 14:00' }, expiresAt },
        ],
      },
    });
    recordSent();
    app.get(ReaderUiRegistry).invalidate('test-hooks', { readerId: reader.id });
    await waitFor(
      () => sentOf(AttractapEventType.UI_SLOT_UPDATE).some((m) => (m.data.payload as { tree: unknown }).tree !== null),
      'the slot shown before the expiry',
    );

    // Keep the reader offline across the expiry: reconnects fail the license check until it is restored.
    const offline = jest.spyOn(app.get(LicenseService), 'verifyLicense').mockRejectedValue(new Error('offline'));
    const slotSends = jest.spyOn(UiSlotService.prototype as unknown as { send: () => number }, 'send');
    try {
      await app.get(AttractapGateway).disconnectReader(reader.id);
      await waitFor(() => !readerConnected(), 'the reader to go offline');
      await new Promise((resolve) => setTimeout(resolve, expiresAt.getTime() - Date.now() + 1_000));
      expect(readerConnected()).toBe(false);
    } finally {
      offline.mockRestore();
    }
    await waitFor(readerConnected, 'reconnect', 60_000);
    await waitFor(
      () =>
        app
          .get(UiSlotService)
          .contributionsOf(reader.id)
          .some((c) => c.reason === 'expired'),
      'the slot sync after reconnecting',
    );
    const shown = slotSends.mock.calls.filter((call) => (call as unknown[])[2] !== null);
    slotSends.mockRestore();
    expect(shown).toHaveLength(0);
  }, 180_000);

  // ATT-1570: the server's own messages and the reader's own parser. The payment terminal is replaced; nothing reaches SumUp.
  it('shows prices, balance and the running cost, and follows a top-up to its result', async () => {
    const billing = app.get(BillingService);
    const sumUp = app.get(SumUpService);
    await signedIn('reader-billing', async () => {
      await db
        .getRepository(ResourceBillingConfiguration)
        .save({ resourceId: resource.id, creditsPerUsage: 100, creditsPerMinute: 25 });
      await billing.createManualTransaction(operator.id, admin.id, 2450);
    });
    const terminal = { id: 'terminal', name: 'Werkstatt', status: 'paired' } as SumUpReaderDto;
    const startPayment = jest
      .spyOn(sumUp, 'topUpWithReader')
      .mockImplementation((userId, _terminal, amount) => billing.createManualTransaction(userId, admin.id, amount));
    const mocks = [
      startPayment,
      jest.spyOn(sumUp, 'getIsEnabled').mockResolvedValue(true),
      jest.spyOn(sumUp, 'getReaders').mockResolvedValue([terminal]),
      jest.spyOn(sumUp, 'hasLinkedReaders').mockResolvedValue(true),
      jest.spyOn(sumUp, 'checkTopUp').mockResolvedValue(BillingTransactionStatus.Completed),
    ];
    try {
      await desktop().text('1,00 EUR + 0,25 EUR/Min.');
      await desktop().click('1,00 EUR + 0,25 EUR/Min.');
      await desktop().text('Pro Nutzung');
      await desktop().text('0,25 EUR');
      await desktop().click('\u20ac');
      await desktop().text('24,50 EUR');
      await desktop().snapshot('balance');
      await desktop().click('Guthaben aufladen');
      await desktop().text('Guthaben: 24,50 EUR');
      await desktop().click('20 EUR');
      await desktop().text('Bitte am Terminal bezahlen');
      await desktop().text('20,00 EUR sind auf Ihrem Konto.\nNeues Guthaben: 44,50 EUR');
      expect(startPayment).toHaveBeenCalledTimes(1);
      expect(startPayment).toHaveBeenCalledWith(operator.id, 'terminal', 2000);
      await desktop().click('OK');
      await desktop().screen('details');

      await desktop().click('Ressource verwenden');
      await waitFor(async () => (await usages()) === 1, 'usage start');
      await desktop().screen('details');
      // The fee per use and the first started minute.
      await desktop().text('ca. 1,25 EUR');
      await desktop().click('ca. 1,25 EUR');
      await desktop().text('1 Min. \u00d7 0,25 EUR');
      await desktop().snapshot('running-cost');
    } finally {
      for (const mock of mocks) mock.mockRestore();
    }
  }, 180_000);
});
