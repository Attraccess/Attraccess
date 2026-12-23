// Plugins: the plugin settings, Reservations, Status Wall and Matter. The request list needs demo-data/plugins.mjs.
//
// The demo has no Matter devices, so the Matter shots answer some of the plugin's own reads with made-up devices.
import { withAnswers } from '../answers.mjs';
import { DEMO_PASSWORD, PEOPLE } from '../demo.mjs';

const cy = (name) => `[data-cy="${name}"]`;
const tall = (page, height = 1200) => page.setViewportSize({ width: 1280, height });
/** Lists show a spinner until their first answer is there. */
const loaded = (page) =>
  page.waitForFunction(
    () =>
      document.querySelector('main') &&
      ![
        ...document.querySelectorAll('main :is([role=progressbar], [data-slot=spinner], .spinner, [class*=skeleton])'),
      ].some((element) => element.getClientRects().length),
  );

const openBooking = async (page) => {
  await page.locator(cy('reservations-reserve')).click();
  await page.locator(`${cy('reservations-booking-modal')} button:not([disabled]) >> nth=0`).waitFor();
};
/** A day a few days ahead, so other bookings of the demo do not matter. */
const chooseDay = async (page) => {
  const calendar = page.locator(`${cy('reservations-booking-modal')} ${cy('reservations-calendar')}`);
  await calendar.locator('[role="button"]:not([aria-disabled="true"]):not([data-disabled])').nth(2).click();
  await page.locator(cy('reservations-booking-suggestions')).waitFor();
};

const NOW = new Date();
const ago = (days) => new Date(NOW.getTime() - days * 86_400_000).toISOString();
const readyFabric = {
  '/matter/commissioning/readiness': { state: 'ready', storage: 'attached' },
  '/matter/fabric': {
    connected: true,
    storage: 'attached',
    fabric: { state: 'initialized', fabricId: '1', rootCertFingerprint: '5f1c8a90d2e47b3366c1a5f0e9287d41' },
    canCreateFabric: false,
  },
};
const noFabric = {
  '/matter/commissioning/readiness': { state: 'no_fabric', storage: 'attached' },
  '/matter/fabric': {
    connected: true,
    storage: 'attached',
    fabric: { state: 'uninitialized', fabricId: null, rootCertFingerprint: null },
    canCreateFabric: true,
  },
};
const battery = (nodeId, name, percent, extra = {}) => ({
  nodeId,
  endpointId: 1,
  name,
  health: 'reachable',
  percent,
  chargeLevel: 'ok',
  replacementNeeded: false,
  chargingFault: false,
  batteryType: null,
  lastReplaced: null,
  attention: false,
  ...extra,
});
const reading = (value, unit = null) => ({
  available: true,
  value,
  unit,
  observedAt: NOW.toISOString(),
  freshness: 'fresh',
  quality: 'good',
  reason: null,
  lastKnown: null,
});
const state = (key, en, de, type, value, unit = null) => ({
  key,
  name: { en, de },
  type,
  unit,
  cumulative: key === 'energy',
  readable: true,
  reading: reading(value, unit),
});
const action = (key, en, de) => ({ key, name: { en, de }, arguments: [], timeoutSeconds: 15, confirms: key === 'on' });
const plug = (t) => ({
  provider: 'matter',
  providerName: 'Matter',
  id: '5',
  name: t('Bandsäge', 'Bandsaw'),
  health: { state: 'reachable', reason: null, since: ago(6) },
  removable: true,
  renamable: true,
  attention: [],
  missing: null,
  picture: { provider: 'matter', product: null, logo: null, images: [], pending: false },
  parts: [
    {
      key: '1',
      name: { en: 'Socket (1)', de: 'Steckdose (1)' },
      states: [
        state('on', 'Switch: On', 'Schalter: Ein', 'boolean', true),
        state('power', 'Power meter: Active power', 'Leistungsmesser: Wirkleistung', 'number', 412.5, 'W'),
        state('energy', 'Energy meter: Energy imported', 'Energiezähler: Bezogene Energie', 'number', 86.2, 'kWh'),
      ],
      events: [],
      actions: [action('on', 'On', 'Ein'), action('off', 'Off', 'Aus'), action('toggle', 'Toggle', 'Umschalten')],
    },
  ],
  flows: [],
});
const device = { '/devices/matter/5/details': plug };

export default [
  // ----- Plugin settings ---------------------------------------------------------------------------------------------
  {
    name: 'plugins-list',
    path: '/settings/plugins',
    run: async (page) => {
      await tall(page, 1500);
      await loaded(page);
    },
    clip: '[data-cy="plugins-list-card"] table',
  },
  {
    name: 'plugins-marketplace',
    path: '/settings/plugins',
    run: async (page, { t }) => {
      await page.getByRole('button', { name: t('Plugin installieren', 'Install plugin') }).click();
      await page.getByRole('menuitem', { name: t('Marktplatz durchsuchen', 'Browse marketplace') }).click();
      await page.getByRole('dialog').getByText('Matter').first().waitFor({ timeout: 60000 });
    },
    clip: '[role=dialog]',
  },
  {
    name: 'plugins-automatic-updates',
    path: '/settings/plugins',
    run: async (page, { t }) => {
      await page
        .getByText(t('Updates automatisch installieren', 'Install updates automatically'), { exact: true })
        .click();
      await page.getByText(t('Mittwoch', 'Wednesday'), { exact: true }).click();
    },
    clip: cy('plugins-auto-updates-panel'),
  },
  {
    name: 'plugins-remove',
    path: '/settings/plugins',
    run: async (page, { t }) => {
      await page.locator('main table tr', { hasText: 'status-wall' }).getByRole('button').last().click();
      await page.getByRole('menuitem', { name: t('Plugin entfernen', 'Remove plugin') }).click();
      await page
        .getByText(t('Die Daten des Plugins auch dauerhaft löschen', "Also delete the plugin's data permanently"))
        .waitFor();
    },
    clip: '[role=alertdialog], [role=dialog]',
  },

  // ----- Reservations ------------------------------------------------------------------------------------------------
  {
    name: 'reservations-book',
    as: 'colleague',
    path: '/resources/1',
    run: async (page) => {
      await tall(page, 1800);
      await openBooking(page);
      await chooseDay(page);
      await page
        .locator(`${cy('reservations-booking-suggestions')} label, ${cy('reservations-booking-suggestions')} button`)
        .nth(1)
        .click();
    },
    clip: '[role=dialog]',
  },
  {
    name: 'reservations-book-other-time',
    as: 'colleague',
    path: '/resources/1',
    run: async (page) => {
      await tall(page);
      await openBooking(page);
      await chooseDay(page);
      await page
        .locator(`${cy('reservations-booking-suggestions')} label, ${cy('reservations-booking-suggestions')} button`)
        .nth(1)
        .click();
      await page.locator(cy('reservations-booking-other-time')).click();
      await page.locator(cy('reservations-booking-timeline')).waitFor();
    },
    clip: '[role=dialog]',
  },
  {
    name: 'reservations-calendar',
    path: '/reservations?scope=all',
    run: loaded,
    clip: cy('reservations-calendar'),
  },
  { name: 'reservations-approvals', path: '/reservations/approvals', run: loaded, clip: cy('reservations-page') },
  {
    name: 'reservations-settings',
    path: '/resources/4/settings',
    run: (page) => tall(page, 2600),
    clip: (page, { t }) => page.locator('main section').filter({ hasText: t('Buchungsregeln', 'Booking rules') }),
  },
  {
    name: 'reservations-feed',
    as: 'member',
    path: '/reservations',
    run: async (page, { t }) => {
      await page.locator(cy('reservations-feed-create')).click();
      await page.getByRole('dialog').getByRole('textbox').first().fill(t('Meine Buchungen', 'My bookings'));
      await page.getByRole('dialog').getByText(t('Nur meine eigenen Buchungen', 'Only my own bookings')).click();
    },
    clip: '[role=dialog]',
  },

  // ----- Status Wall -------------------------------------------------------------------------------------------------
  {
    name: 'status-wall-display',
    as: null,
    viewport: 'wide',
    path: async (page) => {
      const { request } = page.context();
      const login = { username: PEOPLE.admin.username, password: DEMO_PASSWORD, tokenLocation: 'body' };
      const { authToken } = await (await request.post('/api/auth/session/local', { data: login })).json();
      const headers = { Authorization: `Bearer ${authToken}` };
      const [wall] = await (await request.get('/api/status-wall/walls', { headers })).json();
      return `/status-wall/${wall.token}`;
    },
    run: (page) =>
      page.waitForFunction(
        () =>
          document.images.length > 0 && [...document.images].every((image) => image.complete && image.naturalWidth > 0),
      ),
  },
  {
    name: 'status-wall-create',
    path: '/status-walls',
    run: async (page, { t }) => {
      await page.getByRole('button', { name: t('Neue Statuswand', 'New status wall') }).click();
      await page.getByRole('dialog').getByRole('textbox').first().fill(t('Werkstatthalle', 'Workshop hall'));
    },
    clip: '[role=dialog]',
  },

  // ----- Matter ------------------------------------------------------------------------------------------------------
  {
    name: 'matter-set-up',
    path: withAnswers(noFabric, '/settings?matterTab=network'),
    run: (page, { t }) =>
      page
        .getByRole('button', { name: t('Matter einrichten', 'Set up Matter') })
        .first()
        .click(),
    clip: '[role=dialog], [role=alertdialog]',
  },
  {
    name: 'matter-add-code',
    path: withAnswers(readyFabric, '/devices/new/matter'),
    run: async (page, { t }) => {
      await page.getByText(t('Eingeben', 'Type'), { exact: true }).first().click();
      await page.locator(cy('matter-code-input')).last().fill('3497-011-2332');
    },
    clip: cy('matter-code-step'),
  },
  {
    name: 'matter-batteries',
    path: withAnswers(
      {
        ...readyFabric,
        '/matter/overview': (t) => ({
          alarms: [],
          batteries: [
            battery('7', t('Bewegungsmelder', 'Motion sensor'), 8, {
              chargeLevel: 'critical',
              replacementNeeded: true,
              batteryType: '1 × CR2450',
              attention: true,
            }),
            battery('9', t('Seitentür', 'Side door'), 46, { batteryType: '4 × AA', lastReplaced: ago(210) }),
            battery('12', t('Lager', 'Storage'), 91, {
              batteryType: '2 × AAA',
              lastReplaced: ago(32),
              health: 'sleeping',
            }),
          ],
        }),
      },
      '/settings?matterTab=batteries',
    ),
    clip: cy('matter-batteries-tab'),
  },
  {
    name: 'matter-device',
    path: withAnswers({ ...readyFabric, ...device }, '/devices/matter/5'),
    run: (page, { t }) =>
      page.getByText(t('Teile · Matter', 'Parts · Matter')).filter({ visible: true }).first().waitFor(),
    clip: 'main',
    padding: 0,
  },
  {
    name: 'matter-device-share',
    path: withAnswers({ ...readyFabric, ...device }, '/devices/matter/5/settings'),
    run: async (page) => {
      await tall(page, 1100);
      await page.locator(cy('matter-share')).waitFor();
    },
    clip: 'main',
    padding: 0,
  },
];
