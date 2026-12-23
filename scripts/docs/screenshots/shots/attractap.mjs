// Readers, cards and reader security. No real reader is connected to the demo, so what only one can deliver (firmware
// versions, a reader waiting to be paired, its colours, created keys) is answered here instead of by the API.
const reply = (page, url, method, json) =>
  page.route(url, (route) => (route.request().method() === method ? route.fulfill({ json }) : route.fallback()));

const LATEST = '2.30.0';
const ago = (minutes) => new Date(Date.now() - minutes * 60_000).toISOString();

const FIRMWARES = [
  ['attractap_touch', 'wifi', 'Attractap Touch'],
  ['attractap_touch_v2', 'wifi', 'Attractap Touch V2'],
  ['attractap_lite', 'ethernet', 'Attractap Lite'],
  ['attractap_bridge', 'gl_s10', 'Attractap BLE Bridge'],
].map(([name, variant, friendlyName]) => ({
  name,
  variant,
  friendlyName,
  variantFriendlyName: variant === 'wifi' ? 'WiFi' : 'Ethernet',
  version: LATEST,
  boardFamily: 'ESP32-S3',
  filename: 'firmware.bin',
  filenameFlashz: 'firmware.zz',
}));

/** The demo readers as current hardware; one of them can still be updated. */
const withReaders = async (page) => {
  const asReader = (reader, index) => ({
    ...reader,
    // Only a reader that connected within the last 30 seconds is offered for new cards.
    lastConnection: ago(index / 10),
    firmware: {
      ...reader.firmware,
      name: index === 0 ? 'attractap_touch' : 'attractap_touch_v2',
      variant: 'wifi',
      version: index === 0 ? '2.29.0' : LATEST,
      capabilities: { ...reader.firmware?.capabilities, cardRelay: true, cardEnrollment: true },
    },
  });
  await page.route(/\/api\/attractap\/readers(\/\d+)?(\?.*)?$/, async (route) => {
    if (route.request().method() !== 'GET') return route.fallback();
    // The page asks again every few seconds, also while it is being closed.
    const response = await route.fetch().catch(() => null);
    const body = await response?.json().catch(() => null);
    if (!body) return route.abort().catch(() => {});
    // The page asks again after an error, so it may see it.
    if (!response.ok()) return route.fulfill({ response, json: body }).catch(() => {});
    return route
      .fulfill({ response, json: Array.isArray(body) ? body.map(asReader) : asReader(body, body.id - 1) })
      .catch(() => {});
  });
  await reply(page, /\/api\/attractap\/firmwares(\?.*)?$/, 'GET', FIRMWARES);
};

const pairing = (kind, more = {}) => ({
  id: `demo-${kind}`,
  state: 'WAITING_FOR_ADMIN',
  kind,
  firmware: {
    name: kind === 'lite' ? 'attractap_lite' : 'attractap_touch_v2',
    variant: kind === 'lite' ? 'ethernet' : 'wifi',
    version: LATEST,
  },
  targetReaderId: null,
  mode: null,
  createdAt: ago(1),
  expiresAt: ago(-9),
  failureReason: null,
  ...more,
});
const TOUCH = pairing('touch');
const LITE = pairing('lite', {
  pattern: ['red', 'blue', 'white', 'green', 'yellow', 'blue', 'magenta', 'green'],
  round: 1,
});
const withPairings = (list) => async (page) => {
  await withReaders(page);
  await reply(page, /\/api\/attractap\/pairings(\?.*)?$/, 'GET', list);
  await reply(page, /\/api\/attractap\/pairings\/resolve$/, 'POST', list[0]);
  await reply(page, /\/api\/attractap\/pairings\/demo-\w+$/, 'GET', list[0]);
};

const FINGERPRINT = '4f9d1c7e2ab8056d93e1f4a7c20b8d5e6f7a1903cbe8d24f5a6071b2c3d4e5f6';
const key = (fingerprint) => ({ fingerprint, createdAt: '2026-11-13T09:00:00.000Z' });
const KEYS = {
  status: 'recovery-check-pending',
  restored: false,
  signingKey: key(FINGERPRINT),
  recoveryKey: { ...key([...FINGERPRINT].reverse().join('')), verifiedAt: null },
  readersWithBurnedDigests: 0,
  restoreAllowed: true,
};

/** The account remembers the language it was last used in; other shots may have changed it. */
const inLanguage = (page, locale) =>
  page.route(/\/api\/users\/me(\/locale)?$/, async (route) => {
    // Never saved, so that shots in the other language can run at the same time.
    if (route.request().method() !== 'GET') return route.fulfill({ json: {} });
    const response = await route.fetch().catch(() => null);
    const json = await response?.json().catch(() => null);
    if (!json) return route.abort().catch(() => {});
    return route.fulfill({ response, json: response.ok() ? { ...json, locale } : json }).catch(() => {});
  });

/** Registers the answers, then opens the page (a shot with this has no path of its own). */
const using = (prepare, path, then) => async (page, tools) => {
  await inLanguage(page, tools.language);
  await prepare?.(page);
  await page.goto(path);
  await page.waitForLoadState('networkidle', { timeout: 2500 }).catch(() => {});
  await then?.(page, tools);
};
/** Waits until `selector` is there and nothing in the page has been loading for a second. */
const loaded = async (page, selector) => {
  await page.locator(selector).first().waitFor();
  await page.waitForFunction(() => {
    const busy =
      [...document.querySelectorAll('.spinner, .skeleton')].some((element) => element.checkVisibility()) ||
      [...document.images].some((image) => !image.complete) ||
      /Loading readers|Reader werden geladen/.test(document.body.textContent);
    if (busy) {
      window.quietSince = undefined;
      return false;
    }
    window.quietSince ??= Date.now();
    return Date.now() - window.quietSince > 1000;
  });
};
/** Room for a whole dialog, so that nothing in it has to scroll. */
const tall = (page) => page.setViewportSize({ width: 1280, height: 1180 });
const ROW = 'main tbody tr:has(td:nth-child(2)), main [role=row]:has([role=gridcell]:nth-child(2))';
const button = (page, name) => page.getByRole('button', { name, exact: true });
const dialog = '[role=dialog]';
const READERS = '/attractap/readers';

/** One tab of the settings of the reader at the laser cutter. */
const editor = (name, tab) => ({
  name,
  clip: dialog,
  run: using(withReaders, '/attractap/readers?editReader=1', async (page) => {
    await page.locator('[data-cy=attractap-editor-security-tab]').waitFor();
    await page.waitForFunction(() => document.querySelector('[role=dialog] input')?.value);
    await tall(page);
    if (tab) await page.locator(`[data-cy=attractap-editor-${tab}-tab]`).click();
    await page.waitForTimeout(500);
    await loaded(page, dialog);
  }),
});

export default [
  { name: 'attractap-readers', run: using(withReaders, READERS, (page) => loaded(page, ROW)) },
  { name: 'attractap-readers-waiting', run: using(withPairings([TOUCH, LITE]), READERS, (page) => loaded(page, ROW)) },
  editor('attractap-reader-general'),
  editor('attractap-reader-resources', 'resources'),
  editor('attractap-reader-display', 'reader-ui'),
  editor('attractap-reader-pairing', 'security'),
  {
    name: 'attractap-resource-display',
    clip: '[data-cy=resource-reader-ui-settings]',
    run: using(null, '/resources/1/settings', async (page, { t }) => {
      await page
        .getByRole('button', { name: t('Reader-Anzeige', 'Reader display') })
        .first()
        .click();
      await loaded(page, '[data-cy=resource-reader-ui-settings]');
    }),
  },
  {
    name: 'attractap-setup',
    clip: dialog,
    run: using(withReaders, READERS, async (page) => {
      await tall(page);
      await page.locator('[data-cy=attractap-list-open-flasher-button]').click();
      await loaded(page, dialog);
    }),
  },
  {
    name: 'attractap-pair-code',
    clip: dialog,
    run: using(withPairings([TOUCH]), READERS, async (page, { t }) => {
      await button(page, t('Koppeln', 'Pair')).first().click();
      await page
        .locator('[data-cy=attractap-pairing-code-input] input, input[data-cy=attractap-pairing-code-input]')
        .first()
        .fill('K7M4PX');
      await page.locator('[data-cy=attractap-pairing-name]').fill(t('Werkstatttür', 'Workshop door'));
    }),
  },
  {
    name: 'attractap-pair-lite',
    clip: dialog,
    run: using(withPairings([LITE]), READERS, (page, { t }) => button(page, t('Koppeln', 'Pair')).first().click()),
  },
  { name: 'attractap-cards', run: using(null, '/attractap/nfc-cards', (page) => loaded(page, ROW)) },
  {
    name: 'attractap-enroll-card',
    clip: dialog,
    run: using(withReaders, '/attractap/nfc-cards', async (page) => {
      await page.locator('[data-cy=enroll-nfc-card-button-trigger]').click();
      await loaded(page, dialog);
    }),
  },
  {
    name: 'attractap-card-enrollment',
    clip: 'main',
    run: using(null, '/settings/attractap', (page) => loaded(page, '[data-testid=card-writer-mode]')),
  },
  {
    name: 'attractap-security-keys',
    clip: 'main',
    run: using(
      (page) => reply(page, /\/api\/attractap\/secure-boot\/keys$/, 'GET', KEYS),
      '/settings/reader-security',
      (page) => loaded(page, 'main button'),
    ),
  },
];
