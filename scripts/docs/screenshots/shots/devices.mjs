// Pictures of the manual about devices, MQTT, the companion app, Shelly and RabbitMQ.
// The RabbitMQ pictures need the broker described in demo-data/devices.mjs.
const ADD = '/devices/new';
const cy = (name) => `[data-cy="${name}"]`;

/** The path of a page below the first item with this name in a list of the API. */
const pathOf = (list, name, toPath) => async (page) => {
  const answer = await (await page.request.get(`/api${list}`)).json();
  const item = (answer.devices ?? answer).find((entry) => entry.name === name);
  if (!item) throw new Error(`The demo has no "${name}"`);
  return toPath(item);
};
const serverPage = (name) => pathOf('/mqtt/servers', name, ({ id }) => `/devices/mqtt/servers/${id}`);

/** Answers a request of the page with made-up data, so the picture needs no real device and searches no real network. */
const pretend = (page, url, body) => page.route(url, (route) => route.fulfill({ json: body }));
/** Waits until this many plugs show their energy counter instead of "Not available". */
const withValues = (count) => (page) =>
  page
    .getByText(/12[.,]71/)
    .nth(count - 1)
    .waitFor({ timeout: 40000 });
/** Waits until nothing on the page is still loading. */
const loaded = (page) =>
  page.locator('main [data-slot="spinner"]').first().waitFor({ state: 'detached', timeout: 90000 });
const tall = (page, height) => page.setViewportSize({ width: 1280, height });

const lastSeen = new Date(Date.now() - 60_000).toISOString();
const companion = (id, name, platform = 'win32') => ({
  id,
  name,
  platform,
  resources: [],
  locked: true,
  connected: true,
  lastConnection: lastSeen,
  firstConnection: lastSeen,
  appVersion: '2.0.0',
});
const COMPANIONS = [companion(1, 'K7PM'), companion(2, 'X4RD', 'ipados')];
const shelly = (deviceId, name, model, isNew) => ({
  deviceId,
  name,
  model,
  ipAddress: `192.168.1.${deviceId}`,
  generation: 3,
  authState: 'none',
  isNew,
  source: 'mdns',
});

const shots = [
  { name: 'devices-list', path: '/devices', run: withValues(2), clip: 'main', padding: 0, maxHeight: 510 },
  {
    name: 'devices-kinds',
    path: '/devices',
    run: async (page, { t }) => {
      await page
        .getByRole('button', { name: t('Gerät hinzufügen', 'Add device') })
        .first()
        .click();
      // The kinds of the plugins appear a moment after the built-in ones.
      for (const provider of ['matter', 'shelly', 'printers', 'wago'])
        await page
          .getByRole('dialog')
          .locator(cy(`device-add-kind-${provider}`))
          .waitFor({ timeout: 90000 });
    },
    clip: (page) => page.getByRole('dialog').last(),
    padding: 0,
  },
  {
    name: 'devices-page',
    path: pathOf('/devices', 'Laser plug', ({ provider, id }) => `/devices/${provider}/${id}/overview`),
    run: withValues(1),
    clip: 'main',
    padding: 0,
    maxHeight: 640,
  },
  {
    name: 'devices-on-resource',
    path: '/resources/1',
    run: (page) => tall(page, 1900),
    clip: '[data-cy="resource-card-devices"], [data-cy="resource-summary-devices"]',
  },
  {
    name: 'devices-mqtt-found',
    path: `${ADD}/mqtt`,
    run: async (page) => {
      await page.locator(cy('device-found')).first().waitFor({ timeout: 90000 });
    },
    clip: 'main',
    padding: 0,
  },
  {
    name: 'devices-http-form',
    path: `${ADD}/http`,
    run: async (page) => {
      await tall(page, 1500);
      await page.locator(cy('device-start-empty')).click();
      await page.locator(cy('device-form')).waitFor();
    },
    clip: 'main',
    padding: 0,
    maxHeight: 1040,
  },
  {
    name: 'devices-shelly-add',
    path: async (page) => {
      const devices = [shelly(21, 'Extraction', 'S3PL-00112EU', true), shelly(22, 'Saw', 'S3PL-00112EU', true)];
      await pretend(page, '**/api/shelly/discovery', { subnets: ['192.168.1.0/24'], probed: 254, devices });
      const known = devices.map((device) => ({
        ...device,
        id: device.deviceId,
        hardwareId: `plug-${device.deviceId}`,
      }));
      await pretend(page, '**/api/shelly/devices', known);
      return `${ADD}/shelly`;
    },
    run: async (page) => {
      await tall(page, 960);
      await page.getByText('Saw', { exact: true }).first().waitFor({ timeout: 90000 });
    },
    clip: 'main',
    padding: 0,
  },
  {
    name: 'devices-companion',
    path: async (page) => {
      const platforms = [
        { platform: 'win32', arch: 'x64' },
        { platform: 'darwin', arch: 'arm64' },
        { platform: 'linux', arch: 'x64' },
      ];
      await pretend(page, '**/api/companion/versions', { version: '2.0.0', buildId: 'manual', platforms });
      await pretend(page, '**/api/companion-devices', []);
      return `${ADD}/companion`;
    },
    run: async (page, { t }) => {
      await tall(page, 1100);
      await page.getByText(t('Warten auf einen neuen PC', 'Waiting for a new PC')).waitFor({ timeout: 90000 });
      // Only PCs that register while the page is open are shown.
      await pretend(page, '**/api/companion-devices', COMPANIONS);
      await page.getByText('X4RD').waitFor({ timeout: 90000 });
    },
    clip: 'main',
    padding: 0,
    maxHeight: 985,
  },
  {
    name: 'mqtt-server-new',
    path: '/devices/mqtt/servers/new',
    run: async (page, { t }) => {
      await page.getByRole('textbox', { name: 'Name' }).fill(t('Werkstatt', 'Workshop'));
      await page.getByRole('textbox', { name: 'Host' }).fill('192.168.1.20');
    },
    clip: 'main',
    padding: 0,
    maxHeight: 585,
  },
  {
    name: 'mqtt-explorer',
    path: serverPage('Workshop MQTT'),
    run: async (page) => {
      await tall(page, 1500);
      await page.locator(cy('edit-mqtt-server-explorer-section')).getByRole('button').first().click();
      await page.locator(cy('mqtt-explorer-filter-input')).fill('zigbee2mqtt/#');
      await page.locator(cy('mqtt-explorer-subscribe')).click();
      await page.locator(cy('mqtt-explorer-message-row')).first().waitFor({ timeout: 90000 });
    },
    clip: cy('edit-mqtt-server-explorer-section'),
  },
  {
    name: 'mqtt-scada-feed',
    path: serverPage('Workshop MQTT'),
    run: async (page) => {
      await tall(page, 1900);
      await page.locator(cy('edit-mqtt-server-scada-section')).getByRole('button').first().click();
      await page.locator(cy('scada-feed-form')).waitFor();
    },
    clip: cy('edit-mqtt-server-scada-section'),
  },
  {
    name: 'devices-rabbitmq',
    path: serverPage('RabbitMQ'),
    run: async (page) => {
      await tall(page, 2600);
      await page.locator('[data-cy^="rabbitmq-status-panel"]').waitFor({ timeout: 90000 });
      await page.getByText('guest', { exact: true }).first().waitFor({ timeout: 90000 });
      await loaded(page);
    },
    clip: (page) => page.locator('[data-cy^="rabbitmq-status-panel"]').locator('..'),
  },
];

/** The account remembers the language it was last used in, and other shots change it: answer with the wanted one. */
async function inLanguage(page) {
  const locale = await page.evaluate(() => navigator.language.slice(0, 2));
  await page.route(/\/api\/users\/me(\/locale)?$/, async (route) => {
    if (route.request().method() !== 'GET') return route.fulfill({ json: {} });
    const response = await route.fetch();
    return route.fulfill({ response, json: { ...(await response.json()), locale } });
  });
}

export default shots.map((shot) => ({
  ...shot,
  path: async (page) => {
    await inLanguage(page);
    return typeof shot.path === 'function' ? shot.path(page) : shot.path;
  },
}));
