import { machinePicture } from '../demo.mjs';

/** Answers an API path with own data, for states the shared demo must not have (alerts, card readers, licenses). */
const answer = (page, path, body) => page.route(`**/api/${path}`, (route) => route.fulfill({ json: body }));

/** Shows a real-looking address instead of the one of the demo. */
const withPublicUrl = (page) =>
  page.route('**/api/settings**', async (route) => {
    if (route.request().method() !== 'GET') return route.continue();
    const response = await route.fetch();
    const body = (await response.text()).replaceAll('http://localhost:4270', 'https://attraccess.example.org');
    return route.fulfill({ response, body });
  });

const languageOf = (page) => page.evaluate(() => navigator.language).catch(() => 'en');

const ago = (minutes) => new Date(Date.now() - minutes * 60_000).toISOString();

const alertTexts = {
  en: {
    title: 'Emails cannot be sent',
    body: 'Attraccess has not been able to hand emails to the SMTP server for 25 minutes. Nobody receives emails from Attraccess until this is fixed. Check the SMTP host, port, encryption and credentials.',
    mqttTitle: 'MQTT broker Workshop is unreachable',
    mqttBody:
      'Attraccess has not been connected to the MQTT broker Workshop for 5 minutes. Devices and resources that use it do not work. Check that the broker is running and that its address and credentials are right.',
  },
  de: {
    title: 'E-Mails können nicht versendet werden',
    body: 'Attraccess kann seit 25 Minuten keine E-Mails an den SMTP-Server übergeben. Bis das behoben ist, erhält niemand E-Mails von Attraccess. Prüfen Sie Host, Port, Verschlüsselung und Zugangsdaten des SMTP-Servers.',
    mqttTitle: 'MQTT-Broker Werkstatt ist nicht erreichbar',
    mqttBody:
      'Attraccess ist seit 5 Minuten nicht mit dem MQTT-Broker Werkstatt verbunden. Geräte und Ressourcen, die ihn nutzen, funktionieren nicht. Prüfen Sie, ob der Broker läuft und ob Adresse und Zugangsdaten stimmen.',
  },
};

async function mockAlerts(page) {
  const texts = alertTexts[(await languageOf(page)).startsWith('de') ? 'de' : 'en'];
  const alert = { firstSeenAt: ago(25), lastSeenAt: ago(1), occurrenceCount: 6 };
  await answer(page, 'system-alerts', [
    {
      key: 'email.smtp.delivery_failed',
      type: 'email.smtp.delivery_failed',
      severity: 'critical',
      title: texts.title,
      body: texts.body,
      link: '/settings/email',
      detail: 'ECONNREFUSED',
      openedAt: ago(15),
      ...alert,
    },
  ]);
  const entry = { category: 'system_alerts', readAt: null, resolvedAt: null, url: '/settings/email', alert: null };
  await page.route('**/api/notifications/centre**', (route) => {
    if (route.request().url().includes('unread-count')) return route.fulfill({ json: { count: 1 } });
    return route.fulfill({
      json: {
        data: [
          {
            ...entry,
            id: 2,
            title: texts.title,
            body: texts.body,
            severity: 'critical',
            createdAt: ago(15),
            updatedAt: ago(15),
            alertKey: 'email.smtp.delivery_failed',
            alert: { key: 'email.smtp.delivery_failed', ...alert },
          },
          {
            ...entry,
            id: 1,
            title: texts.mqttTitle,
            body: texts.mqttBody,
            severity: 'warning',
            createdAt: ago(1500),
            updatedAt: ago(1500),
            readAt: ago(1400),
            alertKey: 'mqtt.server.unreachable:server:1',
            resolvedAt: ago(1440),
            url: null,
          },
        ],
        total: 2,
        page: 1,
        limit: 20,
      },
    });
  });
}

/** Makes the window higher, so that long cards fit in one picture. */
const makeTall = (page, height) => page.setViewportSize({ width: page.viewportSize().width, height });

/** An entry for a wrong PIN on an iPad. Its photos are drawings: no real people in the manual. */
async function mockAuditPhotos(page) {
  const german = (await languageOf(page)).startsWith('de');
  const item = {
    id: 471,
    at: ago(12),
    domain: 'administration',
    action: 'device.pin_entered',
    outcome: 'failed',
    pluginId: 'core',
    subjectType: 'device',
    subjectId: 4,
    subjectLabel: german ? 'iPad am Lasercutter' : 'Laser cutter iPad',
    subjectLabelSource: 'recorded',
    actorId: null,
    actorDisplayName: null,
    actorUsername: null,
    actorUsernameSource: null,
    operationId: '6d0f7a34-51c2-4e7b-9a63-0c1f8e2b7d20',
    authenticationMethod: 'core',
    apiTokenId: null,
    ipAddress: null,
    userAgent: null,
    details: { provider: 'companion', deviceId: '4', wrongTries: 2 },
    photos: ['front', 'back'].map((camera) => ({ camera, state: 'stored', reason: null })),
  };
  await page.route('**/api/admin/audit-log?**', (route) =>
    route.fulfill({ json: { items: [item], nextCursor: null } }),
  );
  await page.route('**/api/admin/audit-log/photos/**', (route) =>
    route.fulfill({
      contentType: 'image/svg+xml',
      body: route.request().url().endsWith('front')
        ? machinePicture('user-round', '#5b7c99')
        : machinePicture('door-open', '#8a7a5c'),
    }),
  );
  return '/settings/audit-log';
}

/** Audit events of one working day, with the actions and details the API records. */
async function mockAuditLog(page) {
  const german = (await languageOf(page)).startsWith('de');
  const anna = { actorId: 1, actorDisplayName: 'Anna Berger', actorUsername: 'anna.berger' };
  const clara = { actorId: 3, actorDisplayName: 'Clara Vogt', actorUsername: 'clara.vogt' };
  const resource = (subjectId, subjectLabel) => ({
    domain: 'resource',
    subjectType: 'resource',
    subjectId,
    subjectLabel,
  });
  const user = (subjectId, subjectLabel) => ({
    domain: 'identity',
    subjectType: 'identity.user',
    subjectId,
    subjectLabel,
  });
  const events = [
    {
      ...anna,
      ...resource(1, 'Epilog Fusion Laser'),
      action: 'resource.updated',
      details: {
        before: { description: german ? 'CO₂-Laser, 60 W' : 'CO₂ laser, 60 W' },
        after: { description: german ? 'CO₂-Laser, 80 W, neue Röhre' : 'CO₂ laser, 80 W, new tube' },
      },
    },
    {
      ...clara,
      ...resource(1, 'Epilog Fusion Laser'),
      action: 'introduction.granted',
      details: { recipientUserId: 2 },
    },
    { ...anna, ...user(5, 'Elif Aydin'), action: 'identity.user_role_assigned', details: {} },
    {
      ...anna,
      domain: 'billing',
      subjectType: 'identity.user',
      subjectId: 2,
      subjectLabel: 'Ben Schulz',
      action: 'billing.transaction.created',
      details: { amount: 5000 },
    },
    {
      ...user(4, 'David Kern'),
      actorId: null,
      actorDisplayName: null,
      actorUsername: null,
      action: 'identity.login',
      outcome: 'failed',
      details: { reason: 'invalid_credentials' },
    },
    { ...clara, ...resource(3, 'Prusa MK4 #1'), action: 'health.transition', details: {} },
  ];
  await page.route('**/api/admin/audit-log?**', (route) =>
    route.fulfill({
      json: {
        items: events.map((event, index) => ({
          id: 460 - index,
          at: ago(12 + index * 47),
          pluginId: null,
          operationId: `6d0f7a34-51c2-4e7b-9a63-0c1f8e2b7d1${index}`,
          authenticationMethod: 'session',
          apiTokenId: null,
          outcome: 'succeeded',
          ipAddress: null,
          userAgent: null,
          actorUsernameSource: event.actorId === null ? null : 'recorded',
          subjectLabelSource: 'recorded',
          ...event,
        })),
        nextCursor: null,
      },
    }),
  );
  return '/settings/audit-log';
}

const settingsContent = '[data-slot="settings-content"]';

export default [
  { name: 'settings-directory', path: '/settings' },
  {
    name: 'settings-general',
    path: async (page) => {
      await withPublicUrl(page);
      return '/settings/general';
    },
    viewport: 'desktop',
  },
  {
    name: 'settings-licenses',
    path: async (page) => {
      await withPublicUrl(page);
      await answer(page, 'license-keys', [
        {
          id: 'a1b2c3d4e5f6',
          kind: 'commercial',
          valid: true,
          modules: ['attractap', 'billing', 'maintenance'],
          usageLimits: { users: 250, resources: 50 },
          expiresAt: '2027-12-31T00:00:00.000Z',
          source: 'managed',
          licenseId: 'LIC-1',
        },
        {
          id: 'f6e5d4c3b2a1',
          kind: 'nonProfit',
          valid: true,
          modules: ['sso'],
          usageLimits: {},
          expiresAt: '2027-12-31T00:00:00.000Z',
          source: 'manual',
        },
      ]);
      await answer(page, 'license-server/status', {
        enabled: true,
        telemetryEnabled: true,
        serverUrl: 'https://license.attraccess.com',
        instanceId: '3f0c1a52-6f0e-4c7b-9f43-2f1d7c0b8a11',
        connection: 'connected-live',
        lastSyncAt: ago(3),
        lastError: null,
        lastErrorCode: null,
        lastErrorAt: null,
        keyListVersion: 4,
      });
      return '/settings/general';
    },
    run: async (page, { t }) => {
      await makeTall(page, 700);
      const first = page.locator('main').getByText(t('Lizenzschlüssel', 'License keys'), { exact: true }).first();
      await first.evaluate((element) => {
        element.style.scrollMarginTop = '24px';
        element.scrollIntoView({ block: 'start' });
      });
    },
  },
  {
    name: 'settings-security',
    path: '/settings/security',
    // Only the first group: the sign-in limits below it are raised in the demo.
    run: async (page, { t }) => {
      const next = page.getByRole('heading', { name: t('Anmeldedrosselung', 'Sign-in throttling') });
      await next.evaluate((heading) => {
        for (let part = heading.parentElement; part; part = part.nextElementSibling) part.style.display = 'none';
      });
    },
    clip: settingsContent,
  },
  {
    name: 'settings-network-restriction',
    path: async (page) => {
      await page.route('**/api/settings/network-restriction', (route) =>
        route.fulfill({
          json: {
            enabled: true,
            allowedRanges: ['192.168.1.0/24'],
            ipSource: 'client',
            headerName: 'X-Real-Ip',
            detectedAddress: '192.168.1.23',
            detectedInside: true,
            detectedSubnet: '192.168.1.0/24',
            serverRanges: ['192.168.1.0/24'],
          },
        }),
      );
      return '/settings/security';
    },
    run: (page) => makeTall(page, 1700),
    clip: '[data-testid="network-restriction-card"]',
  },
  {
    name: 'settings-monitoring',
    path: '/settings/monitoring',
    run: (page) => makeTall(page, 1100),
    clip: settingsContent,
  },
  { name: 'settings-about', path: '/settings/about', clip: settingsContent },
  { name: 'settings-audit-log', path: mockAuditLog, run: (page) => makeTall(page, 900) },
  {
    name: 'settings-audit-event',
    path: mockAuditLog,
    run: async (page) => {
      await page.locator('tbody tr').filter({ hasText: 'Epilog Fusion Laser' }).first().click();
      await page.getByRole('dialog').waitFor();
    },
  },
  {
    name: 'settings-audit-photos',
    path: mockAuditPhotos,
    run: async (page) => {
      await page.locator('tbody tr').first().click();
      await page.getByRole('dialog').getByRole('img').nth(1).waitFor();
    },
  },
  {
    name: 'settings-system-alert-banner',
    path: async (page) => {
      await mockAlerts(page);
      return '/resources';
    },
    maxHeight: 420,
    clip: 'body',
    padding: 0,
  },
  {
    name: 'settings-system-alert-centre',
    path: async (page) => {
      await mockAlerts(page);
      return '/resources';
    },
    run: async (page, { t }) =>
      page
        .getByRole('button', { name: t(/^Benachrichtigungen/, /^Notifications/) })
        .first()
        .click(),
  },
  { name: 'billing-own', path: '/billing', as: 'member' },
  {
    name: 'billing-transaction',
    path: '/billing',
    as: 'member',
    run: async (page) => page.locator('tbody tr').filter({ hasText: '-5' }).first().click(),
  },
  {
    name: 'billing-top-up',
    path: async (page) => {
      await answer(page, 'billing/sumup/configuration', { enabled: true });
      await answer(page, 'billing/sumup/readers', [
        {
          id: 'rdr_1',
          name: 'Theke',
          status: 'paired',
          device: { identifier: 'U1', model: 'solo' },
          created_at: ago(9000),
          updated_at: ago(9000),
        },
      ]);
      return '/billing';
    },
    as: 'member',
  },
  {
    name: 'billing-administration',
    path: '/billing/administration',
    run: async (page) => {
      await page.locator('[data-cy="user-picker-open"]').click();
      await page.locator('[data-cy^="user-picker-item-"]').filter({ hasText: 'Ben Schulz' }).click();
      await page.locator('tbody tr').first().waitFor();
      await makeTall(page, 1000);
    },
  },
  {
    name: 'billing-prices',
    path: '/resources/1',
    run: async (page, { t }) => {
      await page
        .getByRole('button', { name: t(/^Preise/, /^Prices/) })
        .first()
        .click();
      await page.getByRole('button', { name: t('Abrechnung bearbeiten', 'Edit billing') }).click();
      await page.getByRole('dialog').last().getByRole('textbox').first().waitFor();
    },
  },
];
