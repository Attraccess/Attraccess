// The browser path of Bluetooth commissioning (ATT-1008) in a real Chromium against a running dev stack
// (`pnpm serve --with-matter`, Matter connected, an account with `matter.devices.commission`). Web Bluetooth is
// replaced by a page script whose GATT calls reach a factory-new virtual Wi-Fi light in this process, so the page's
// relay, the plugin backend, the sidecar's BTP seam and PASE all run for real.
//
// Opt in: MATTER_BROWSER_E2E_URL=http://localhost:4200 MATTER_BROWSER_E2E_USER=… MATTER_BROWSER_E2E_PASSWORD=…
// Without it the suite is skipped (CI has no dev stack). The dev sidecar trusts only production PAAs, so a run that
// gets through PASE ends `attestation_failed` for the virtual device; the acceptance suite covers the full success.
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { chromium, selectors, type Browser, type BrowserContext, type Page } from 'playwright';
import { freeUdpPort } from '../../../matter-sidecar/src/testing/ports';
import {
  startVirtualBleDevice,
  type VirtualBleDevice,
} from '../../../matter-sidecar/src/testing/virtual-ble-device.test-utils';

const BASE = process.env.MATTER_BROWSER_E2E_URL;
const USER = process.env.MATTER_BROWSER_E2E_USER ?? '';
const PASSWORD = process.env.MATTER_BROWSER_E2E_PASSWORD ?? '';
const WIFI = { ssid: 'Makerspace', passphrase: 'correct horse battery' };
const SLOW = { timeout: 30_000 };

type Chooser = 'device' | 'NotFoundError' | 'NotAllowedError';

/** The page's stand-in for Web Bluetooth. Every GATT call goes to the `bleOp` binding; the test pushes indications. */
const FAKE_WEB_BLUETOOTH = `(() => {
  if (window.__fakeBle === 'off') {
    Object.defineProperty(Navigator.prototype, 'bluetooth', { configurable: true, get: () => undefined });
    return;
  }
  const decode = (b64) => { const bytes = Uint8Array.from(atob(b64), (c) => c.charCodeAt(0)); return new DataView(bytes.buffer); };
  const encode = (value) => {
    const bytes = value instanceof Uint8Array ? value : new Uint8Array(value.buffer ?? value, value.byteOffset ?? 0, value.byteLength);
    let binary = ''; for (const byte of bytes) binary += String.fromCharCode(byte); return btoa(binary);
  };
  const op = async (name, arg) => {
    const answer = await window.bleOp(name, arg);
    if (answer && answer.error) throw new DOMException(answer.error, answer.error);
    return answer;
  };
  const characteristic = (uuid) => Object.assign(new EventTarget(), {
    uuid, value: undefined,
    writeValueWithResponse: (value) => op('write', encode(value)),
    readValue: async () => decode((await op('read')).value),
    async startNotifications() { return this; },
    async stopNotifications() { return this; },
  });
  const chars = {
    '18ee2ef5-263d-4559-959f-4f9c429f9d11': characteristic('c1'),
    '18ee2ef5-263d-4559-959f-4f9c429f9d12': characteristic('c2'),
    '64630238-8772-45f2-b87d-748a83218f04': characteristic('c3'),
  };
  const device = new EventTarget();
  const gatt = {
    connected: false,
    async connect() { await op('connect'); gatt.connected = true; return gatt; },
    disconnect() { if (!gatt.connected) return; gatt.connected = false; void window.bleOp('disconnect'); },
    async getPrimaryService() { return { getCharacteristic: async (uuid) => chars[String(uuid).toLowerCase()] }; },
  };
  Object.assign(device, {
    id: 'virtual', name: 'Virtual light', gatt,
    async watchAdvertisements() {
      const { value } = await op('advertisement');
      const event = new Event('advertisementreceived');
      event.serviceData = new Map([['0000fff6-0000-1000-8000-00805f9b34fb', decode(value)]]);
      setTimeout(() => device.dispatchEvent(event), 10);
    },
  });
  window.__bleIndicate = (b64) => { const c2 = chars['18ee2ef5-263d-4559-959f-4f9c429f9d12']; c2.value = decode(b64); c2.dispatchEvent(new Event('characteristicvaluechanged')); };
  window.__bleDrop = () => { gatt.connected = false; device.dispatchEvent(new Event('gattserverdisconnected')); };
  Object.defineProperty(Navigator.prototype, 'bluetooth', {
    configurable: true,
    get: () => ({ requestDevice: async () => { await op('choose'); return device; } }),
  });
})();`;

const encode = (bytes: Uint8Array) => Buffer.from(bytes).toString('base64');
const decode = (value: string) => new Uint8Array(Buffer.from(value, 'base64'));

/** Service data of another Matter device: the same vendor and product, a discriminator that does not fit the code. */
function otherDevice(device: VirtualBleDevice): Uint8Array {
  const data = Uint8Array.from(device.gatt.serviceData() as Uint8Array);
  const discriminator = (device.discriminator ^ 0xf00) & 0xfff;
  data[1] = discriminator & 0xff;
  data[2] = (data[2] & 0xf0) | (discriminator >> 8);
  return data;
}

interface Radio {
  chooser: Chooser;
  /** From the third write on (past the BTP handshake, into PASE), the device answers only after this resolves. */
  hold?: Promise<void>;
  /** The link is lost on the first write to C1. */
  loseOnWrite?: boolean;
  advertisement?: Uint8Array;
  requests: string[];
  writes: number;
  timings: number[];
}

/** Wires a page's fake Web Bluetooth to the virtual device's GATT server. */
async function bridge(page: Page, device: VirtualBleDevice, radio: Radio) {
  device.gatt.onIndication(
    (value) =>
      void page.evaluate((b64) => (window as never as Fake).__bleIndicate(b64), encode(value)).catch(() => undefined),
  );
  device.gatt.onLinkLost(() => void page.evaluate(() => (window as never as Fake).__bleDrop()).catch(() => undefined));
  await page.exposeBinding('bleOp', async (_source, name: string, arg?: string) => {
    const started = Date.now();
    radio.requests.push(name);
    try {
      if (name === 'choose') return radio.chooser === 'device' ? {} : { error: radio.chooser };
      if (name === 'advertisement')
        return { value: encode(radio.advertisement ?? (device.gatt.serviceData() as Uint8Array)) };
      if (name === 'connect') return (device.gatt.connect(247), {});
      if (name === 'write') {
        radio.writes += 1;
        if (radio.loseOnWrite) {
          await page.evaluate(() => (window as never as Fake).__bleDrop());
          return { error: 'NetworkError' };
        }
        if (radio.writes >= 3) await radio.hold;
        await device.gatt.write(decode(arg as string));
        return {};
      }
      if (name === 'read') return { value: encode(device.gatt.read()) };
      if (name === 'disconnect') return (await device.gatt.disconnect(), {});
      return { error: 'NotSupportedError' };
    } finally {
      radio.timings.push(Date.now() - started);
    }
  });
}

interface Fake {
  __fakeBle?: string;
  __bleIndicate(b64: string): void;
  __bleDrop(): void;
}

(BASE ? describe : describe.skip)('Bluetooth commissioning in the browser (dev stack)', () => {
  jest.setTimeout(180_000);
  let browser: Browser;
  let context: BrowserContext;
  const devices: Array<{ device: VirtualBleDevice; dir: string }> = [];

  /** One sign-in per run, shared by every test's context: the API limits sign-ins per address. */
  let signedIn: Awaited<ReturnType<BrowserContext['storageState']>>;

  beforeAll(async () => {
    selectors.setTestIdAttribute('data-cy');
    browser = await chromium.launch();
    const first = await browser.newContext({ baseURL: BASE });
    const login = await first.request.post('/api/auth/session/local', {
      data: { username: USER, password: PASSWORD, tokenLocation: 'cookie' },
      headers: { Origin: BASE as string },
    });
    expect(login.status()).toBe(201);
    signedIn = await first.storageState();
    await first.close();
  });
  afterAll(() => browser?.close());

  beforeEach(async () => {
    context = await browser.newContext({ baseURL: BASE, storageState: signedIn });
  });

  afterEach(async () => {
    // No session outlives a test: the next one starts clean (one Bluetooth commissioning per user).
    const current = await context.request.get('/api/matter/commissioning/sessions/current');
    const session = current.ok() ? await current.json().catch(() => null) : null;
    if (session?.id && session.state !== 'failed' && session.state !== 'succeeded')
      await context.request.delete(`/api/matter/commissioning/sessions/${session.id}`, {
        headers: { Origin: BASE as string },
      });
    await context.close();
    for (const { device, dir } of devices.splice(0)) {
      await device.stop();
      rmSync(dir, { recursive: true, force: true });
    }
  });

  async function virtualDevice() {
    const dir = mkdtempSync(join(tmpdir(), 'matter-ble-e2e-'));
    const device = await startVirtualBleDevice({ storageDir: dir, port: await freeUdpPort(), wifi: WIFI });
    devices.push({ device, dir });
    return device;
  }

  /**
   * Enters a code; the page picks the transport from it. The virtual device's QR code names Bluetooth only, so it
   * opens the Bluetooth step at once. A manual code first tries the network (the dev sidecar searches for 60 s).
   */
  async function openBluetoothStep(page: Page, code: string, within = SLOW) {
    await page.goto('/matter/commissioning');
    // The page opens on the code: there is no preparation screen to click through.
    await page.getByTestId('matter-code-input').fill(code, SLOW);
    await page.getByTestId('matter-code-start').click();
    await page.getByTestId('matter-bluetooth-step').waitFor(within);
  }

  async function fillWifi(page: Page) {
    await page.getByTestId('matter-wifi-ssid-input').fill(WIFI.ssid);
    await page.getByTestId('matter-wifi-passphrase-input').fill(WIFI.passphrase);
  }

  /** The Wi-Fi, then one click: it opens the browser's device chooser, and choosing the device starts. */
  async function startInBrowser(page: Page) {
    await fillWifi(page);
    await page.getByTestId('matter-bluetooth-start').click();
  }

  /** Still on the Bluetooth step, with no session started. */
  async function nothingStarted(page: Page) {
    expect(await page.getByTestId('matter-bluetooth-step').isVisible()).toBe(true);
    expect(await page.getByTestId('matter-progress-step').count()).toBe(0);
  }

  async function failure(page: Page) {
    const screen = page.getByTestId('matter-failure-screen');
    await screen.waitFor({ timeout: 120_000 });
    const carrier = page.getByTestId('matter-failure-carrier');
    return {
      code: await screen.getAttribute('data-code'),
      carrierReason: (await carrier.count()) ? await carrier.getAttribute('data-reason') : null,
    };
  }

  async function pageWith(device: VirtualBleDevice, radio: Radio, fake: 'on' | 'off' = 'on') {
    const page = await context.newPage();
    if (fake === 'off') await page.addInitScript(() => ((window as never as Fake).__fakeBle = 'off'));
    await page.addInitScript(FAKE_WEB_BLUETOOTH);
    await bridge(page, device, radio);
    return page;
  }

  const radio = (overrides: Partial<Radio> = {}): Radio => ({
    chooser: 'device',
    requests: [],
    writes: 0,
    timings: [],
    ...overrides,
  });

  it('relays BTP and PASE through the page until attestation, which the dev sidecar refuses for a test device', async () => {
    const device = await virtualDevice();
    const link = radio();
    const page = await pageWith(device, link);
    await openBluetoothStep(page, device.codes.qr);
    const started = Date.now();
    await startInBrowser(page);
    const result = await failure(page);
    const total = Date.now() - started;
    expect(result.code).toBe('attestation_failed');
    // PASE and the attestation exchange went over the relay: many writes, each answered quickly.
    expect(link.writes).toBeGreaterThan(5);
    const sorted = [...link.timings].sort((a, b) => a - b);
    const median = sorted[Math.floor(sorted.length / 2)];
    expect(Math.max(...link.timings)).toBeLessThan(2_000);
    expect(total).toBeLessThan(60_000);
    // Measurements for the PR: the relay's GATT round trips seen by the device, and the time to the result.
    process.stdout.write(
      `browser relay: ${link.requests.length} GATT calls, median ${median} ms, max ${Math.max(...link.timings)} ms, total ${total} ms\n`,
    );
    // The setup code and the Wi-Fi credentials stay out of the page's storage and URL.
    const stored = await page.evaluate(
      () => JSON.stringify({ ...localStorage }) + JSON.stringify({ ...sessionStorage }) + location.href,
    );
    for (const secret of [device.codes.qr, device.codes.manual11, WIFI.ssid, WIFI.passphrase])
      expect(stored).not.toContain(secret);
  });

  it('ends with ble_disconnected when the device leaves mid-session', async () => {
    const device = await virtualDevice();
    const page = await pageWith(device, radio({ loseOnWrite: true }));
    await openBluetoothStep(page, device.codes.qr);
    await startInBrowser(page);
    expect(await failure(page)).toEqual({ code: 'ble_disconnected', carrierReason: 'disconnected' });
  });

  it('ends the session when the tab is reloaded mid-session, and never resumes it', async () => {
    const device = await virtualDevice();
    let release = () => undefined as void;
    const link = radio({ hold: new Promise<void>((resolve) => (release = resolve)) });
    const page = await pageWith(device, link);
    await openBluetoothStep(page, device.codes.qr);
    await startInBrowser(page);
    for (let waited = 0; link.writes < 3 && waited < 30_000; waited += 100) await page.waitForTimeout(100);
    expect(link.writes).toBeGreaterThanOrEqual(3);
    await page.reload();
    release();
    const result = await failure(page);
    // Before PASE is established the link counts as never set up: the carrier failed, because the tab went away.
    expect(result).toEqual({ code: 'carrier_unavailable', carrierReason: 'browser_gone' });
  });

  it.each([
    ['NotFoundError', 'cancelled'],
    ['NotAllowedError', 'denied'],
  ] as const)('explains a chooser that ends with %s and starts nothing', async (chooser, problem) => {
    const device = await virtualDevice();
    const page = await pageWith(device, radio({ chooser }));
    await openBluetoothStep(page, device.codes.qr);
    await startInBrowser(page);
    await page.getByTestId(`matter-browser-problem-${problem}`).waitFor(SLOW);
    await nothingStarted(page);
  });

  it('names a chosen device whose discriminator does not fit the code', async () => {
    const device = await virtualDevice();
    const page = await pageWith(device, radio({ advertisement: otherDevice(device) }));
    await openBluetoothStep(page, device.codes.qr);
    await startInBrowser(page);
    await page.getByTestId('matter-browser-mismatch').waitFor(SLOW);
    await nothingStarted(page);
  });

  it('tries a manual code on the network first and continues over Bluetooth when the device is not found', async () => {
    const device = await virtualDevice();
    const page = await pageWith(device, radio());
    await openBluetoothStep(page, device.codes.manual11, { timeout: 120_000 });
    await page.getByTestId('matter-bluetooth-reason-not_found').waitFor(SLOW);
    // No click in between: the step follows on its own, with this browser as the carrier.
    expect(await page.getByTestId('matter-bluetooth-carrier').getAttribute('data-carrier')).toBe('browser');
    await startInBrowser(page);
    expect((await failure(page)).code).toBe('attestation_failed');
  });

  it('never uses this browser without Web Bluetooth: a reader carries the link, or the page says what to do', async () => {
    const device = await virtualDevice();
    const page = await pageWith(device, radio(), 'off');
    await openBluetoothStep(page, device.codes.qr);
    const noCarrier = page.getByTestId('matter-bluetooth-no-carrier');
    if (await noCarrier.count()) {
      // No reader on this dev stack: plain advice, the network as a way out, and no fields that cannot work.
      expect(await noCarrier.textContent()).toContain('Open this page in Chrome or Edge');
      expect(await page.getByTestId('matter-bluetooth-search-network').isVisible()).toBe(true);
      expect(await page.getByTestId('matter-wifi').count()).toBe(0);
    } else {
      expect(await page.getByTestId('matter-bluetooth-carrier').getAttribute('data-carrier')).toBe('reader');
    }
  });
});
