// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest';
import { cleanup, configure, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { CommissioningSessionView } from './commissioning/api';
import { status } from './test-utils/fixtures';
import { MANUAL_11, QR_PAYLOAD } from './test-utils/qrPixels';
import { ALL_KEYS, renderMatter, signIn } from './test-utils/renderMatter';

const api = vi.hoisted(() => ({ getSettings: vi.fn(), getStatus: vi.fn() }));
const commissioning = vi.hoisted(() => ({
  startCommissioning: vi.fn(),
  getCurrentSession: vi.fn(),
  getSession: vi.fn(),
  cancelSession: vi.fn(),
  finishSession: vi.fn(),
}));
const bluetooth = vi.hoisted(() => ({
  listBleReaders: vi.fn(),
  scanBleReader: vi.fn(),
  relayReady: vi.fn(),
  relayHeartbeat: vi.fn(),
  relayAnswer: vi.fn(),
}));
vi.mock('./api', () => api);
vi.mock('./devices/api', async (original) => ({
  ...(await original<typeof import('./devices/api')>()),
  listDevices: async () => [],
}));
vi.mock('./commissioning/api', async (original) => ({
  ...(await original<typeof import('./commissioning/api')>()),
  ...commissioning,
}));
vi.mock('./commissioning/bluetooth/bluetoothApi', async (original) => ({
  ...(await original<typeof import('./commissioning/bluetooth/bluetoothApi')>()),
  ...bluetooth,
}));
vi.mock('./fabric-setup/api', () => ({ getCommissioningReadiness: async () => ({ state: 'ready' }) }));

configure({ testIdAttribute: 'data-cy' });

/** The same device, but its QR code names the IP network only (matter.js encoding). */
const QR_NETWORK_ONLY = 'MT:Y.K90AFN00KA0648G00';

const SSID = 'Workshop-IoT';
const PASSPHRASE = 'correct horse battery staple';
const DEVICE = 'C0:FF:EE:00:00:01';

const session = (overrides: Partial<CommissioningSessionView> = {}): CommissioningSessionView => ({
  id: '11111111-1111-4111-8111-111111111111',
  state: 'running',
  step: 'connecting_ble',
  failure: null,
  attestation: null,
  overrideAvailable: false,
  nodeId: null,
  nodeLabel: null,
  labelWritable: false,
  endpoints: [],
  finished: false,
  bluetooth: { carrier: 'reader', relayId: null },
  startedAt: '2026-12-10T10:00:00.000Z',
  updatedAt: '2026-12-10T10:00:01.000Z',
  finishedAt: null,
  ...overrides,
});

const available = status({
  capabilities: {
    capabilities: [
      { family: 'commissioning', available: true },
      { family: 'inventory', available: true },
    ],
  },
});

/** The discriminator the manual test code names: the short discriminator is its upper 4 bits. */
const fitting = 0xf00;

beforeEach(() => {
  signIn(...ALL_KEYS);
  api.getStatus.mockResolvedValue(available);
  api.getSettings.mockResolvedValue(null);
  commissioning.getCurrentSession.mockResolvedValue(null);
  commissioning.startCommissioning.mockResolvedValue(session({ state: 'pending', step: null }));
  commissioning.getSession.mockResolvedValue(session());
  bluetooth.listBleReaders.mockResolvedValue({
    available: true,
    readers: [
      { readerId: 1, name: 'Workshop', available: true },
      { readerId: 2, name: 'Office', available: false },
    ],
  });
  bluetooth.scanBleReader.mockResolvedValue({
    devices: [
      {
        address: DEVICE,
        addressType: 'random',
        rssi: -58,
        discriminator: fitting,
        vendorId: 0xfff1,
        productId: 0x8000,
      },
      {
        address: 'C0:FF:EE:00:00:02',
        addressType: 'random',
        rssi: -80,
        discriminator: 0x123,
        vendorId: 1,
        productId: 2,
      },
    ],
  });
});

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
  vi.unstubAllGlobals();
});

/** The network attempt ends without finding the device: the flow continues over Bluetooth. */
const notFound = () =>
  session({
    state: 'failed',
    step: 'discovering',
    failure: { code: 'device_not_found' } as never,
    bluetooth: null,
    finishedAt: '2026-12-10T10:01:00.000Z',
  });

async function enterCode(code: string) {
  const user = userEvent.setup();
  renderMatter('/matter/commissioning');
  await user.click(await screen.findByTestId('matter-prepare-continue'));
  await waitFor(() => expect(bluetooth.listBleReaders).toHaveBeenCalled());
  await user.type(screen.getByTestId('matter-code-input'), code);
  await user.click(screen.getByTestId('matter-code-start'));
  return user;
}

/** A manual code: the network attempt finds nothing, and the Bluetooth step follows. */
async function openBluetoothStep(code = MANUAL_11) {
  commissioning.startCommissioning.mockResolvedValueOnce(notFound());
  const user = await enterCode(code);
  await screen.findByTestId('matter-bluetooth-step');
  return user;
}

/** Waits that cover a loaded machine (the whole Nx run in parallel); the defaults are 1 s. */
const SLOW = { timeout: 5_000 };

/**
 * Chooses the device through its row menu and waits until the picker shows it. On a loaded machine the menu's opening
 * animation can swallow the first press on its item, so the choice is tried again (choosing is idempotent).
 */
async function chooseFromRowMenu(user: ReturnType<typeof userEvent.setup>, row: HTMLElement) {
  for (let attempt = 1; ; attempt++) {
    await user.click(within(row).getByRole('button'));
    await user.click(await screen.findByTestId(`matter-reader-device-choose-${DEVICE}`, {}, SLOW));
    try {
      await screen.findByTestId('matter-reader-chosen', {}, { timeout: 2_000 });
      await waitFor(() => expect(screen.queryByRole('menu')).not.toBeInTheDocument(), SLOW);
      return;
    } catch (error) {
      if (attempt === 3) throw error;
    }
  }
}

/**
 * Pastes one field. A menu that just closed hands focus back to its trigger a moment later, which can take it from the
 * field on a loaded machine; the paste is repeated until the field holds the value.
 */
async function fill(user: ReturnType<typeof userEvent.setup>, testId: string, value: string) {
  await waitFor(async () => {
    const input = screen.getByTestId(testId) as HTMLInputElement;
    if (input.value === value) return;
    await user.clear(input);
    await user.click(input);
    await user.paste(value);
    expect(input).toHaveValue(value);
  }, SLOW);
}

/** Fills the Wi-Fi credentials and waits for Start. */
async function fillWifi(user: ReturnType<typeof userEvent.setup>) {
  await fill(user, 'matter-wifi-ssid-input', SSID);
  await fill(user, 'matter-wifi-passphrase-input', PASSPHRASE);
  await waitFor(() => expect(screen.getByTestId('matter-bluetooth-start')).toBeEnabled(), SLOW);
}

describe('the transport follows from the code', () => {
  it('starts a manual code on the network, and continues over Bluetooth when the device is not found there', async () => {
    commissioning.startCommissioning.mockResolvedValueOnce(notFound());
    await enterCode(MANUAL_11);
    await waitFor(() => expect(commissioning.startCommissioning).toHaveBeenCalledWith({ setupCode: MANUAL_11 }));
    expect(await screen.findByTestId('matter-bluetooth-reason-not_found')).toHaveTextContent(
      'The device did not answer on the network',
    );
    expect(screen.queryByTestId('matter-failure-screen')).not.toBeInTheDocument();
    expect(commissioning.startCommissioning).toHaveBeenCalledTimes(1);
  });

  it('goes straight to Bluetooth for a QR code that names Bluetooth only', async () => {
    await enterCode(QR_PAYLOAD);
    expect(await screen.findByTestId('matter-bluetooth-reason-qr')).toHaveTextContent('found over Bluetooth only');
    expect(commissioning.startCommissioning).not.toHaveBeenCalled();
  });

  it('shows the failure for a QR code that names only the network, with no Bluetooth step', async () => {
    commissioning.startCommissioning.mockResolvedValueOnce(notFound());
    await enterCode(QR_NETWORK_ONLY);
    expect(await screen.findByTestId('matter-failure-screen')).toHaveAttribute('data-code', 'device_not_found');
    expect(screen.queryByTestId('matter-bluetooth-step')).not.toBeInTheDocument();
  });

  it('shows any other failure of the network attempt as before', async () => {
    commissioning.startCommissioning.mockResolvedValueOnce(
      session({ state: 'failed', step: 'pase', failure: { code: 'pase_failed' } as never, bluetooth: null }),
    );
    await enterCode(MANUAL_11);
    expect(await screen.findByTestId('matter-failure-screen')).toHaveAttribute('data-code', 'pase_failed');
    expect(screen.queryByTestId('matter-bluetooth-step')).not.toBeInTheDocument();
  });

  it('starts on the network only on a host without Bluetooth for plugins', async () => {
    bluetooth.listBleReaders.mockResolvedValue({ available: false, readers: [] });
    commissioning.startCommissioning.mockResolvedValueOnce(notFound());
    await enterCode(QR_PAYLOAD);
    await waitFor(() => expect(commissioning.startCommissioning).toHaveBeenCalledWith({ setupCode: QR_PAYLOAD }));
    expect(await screen.findByTestId('matter-failure-screen')).toHaveAttribute('data-code', 'device_not_found');
    expect(screen.queryByTestId('matter-bluetooth-step')).not.toBeInTheDocument();
  });

  it('waits for the readers when the code comes first, then decides', async () => {
    let answer: (value: unknown) => void = () => undefined;
    bluetooth.listBleReaders.mockReturnValue(new Promise((resolve) => (answer = resolve)));
    const user = userEvent.setup();
    renderMatter('/matter/commissioning');
    await user.click(await screen.findByTestId('matter-prepare-continue'));
    await user.type(screen.getByTestId('matter-code-input'), QR_PAYLOAD);
    await user.click(screen.getByTestId('matter-code-start'));
    expect(screen.queryByTestId('matter-bluetooth-step')).not.toBeInTheDocument();
    answer({ available: true, readers: [] });
    expect(await screen.findByTestId('matter-bluetooth-step')).toBeInTheDocument();
    expect(commissioning.startCommissioning).not.toHaveBeenCalled();
  });

  it('keeps the code in the field on Back from the Bluetooth step', async () => {
    const user = await enterCode(QR_PAYLOAD);
    await user.click(await screen.findByTestId('matter-bluetooth-back'));
    expect(await screen.findByTestId('matter-code-input')).toHaveValue(QR_PAYLOAD);
  });
});

describe('the reader path', () => {
  it('lists the readers, scans one, marks the device that fits the code and starts with it', async () => {
    const user = await openBluetoothStep();
    // jsdom has no Web Bluetooth: the browser carrier is off and says why, the reader is chosen.
    expect(within(screen.getByTestId('matter-bluetooth-carrier-browser')).getByRole('radio')).toBeDisabled();
    expect(screen.getByTestId('matter-bluetooth-carrier-browser')).toHaveTextContent('Bluetooth needs the page');
    expect(within(screen.getByTestId('matter-reader-2')).getByRole('radio')).toBeDisabled();
    await user.click(within(screen.getByTestId('matter-reader-1')).getByRole('radio'));
    await waitFor(() => expect(bluetooth.scanBleReader).toHaveBeenCalledWith(1), SLOW);
    const row = await screen.findByTestId(`matter-reader-device-${DEVICE}`, {}, SLOW);
    expect(within(row).getByTestId('matter-reader-device-match')).toBeInTheDocument();
    expect(
      within(screen.getByTestId('matter-reader-device-C0:FF:EE:00:00:02')).queryByTestId('matter-reader-device-match'),
    ).not.toBeInTheDocument();

    expect(screen.getByTestId('matter-bluetooth-start')).toBeDisabled();
    await chooseFromRowMenu(user, row);
    await fillWifi(user);
    await user.click(screen.getByTestId('matter-bluetooth-start'));
    await waitFor(
      () =>
        expect(commissioning.startCommissioning).toHaveBeenCalledWith({
          setupCode: MANUAL_11,
          bluetooth: {
            carrier: 'reader',
            readerId: 1,
            device: {
              address: DEVICE,
              addressType: 'random',
              discriminator: fitting,
              vendorId: 0xfff1,
              productId: 0x8000,
            },
            wifi: { ssid: SSID, passphrase: PASSPHRASE },
          },
        }),
      SLOW,
    );
  });

  it('explains a busy reader and lets the person scan again', async () => {
    const { MatterApiError } = await import('./matterApi');
    bluetooth.scanBleReader.mockRejectedValueOnce(new MatterApiError('busy', 409, 'carrier_reader_busy'));
    const user = await openBluetoothStep();
    await user.click(within(screen.getByTestId('matter-reader-1')).getByRole('radio'));
    expect(await screen.findByTestId('matter-reader-scan-error')).toHaveTextContent('busy with another Bluetooth job');
    await user.click(screen.getByTestId('matter-reader-scan'));
    await screen.findByTestId(`matter-reader-device-${DEVICE}`);
  });

  it('chooses the only device that fits the code, and drops the choice for another reader', async () => {
    bluetooth.listBleReaders.mockResolvedValue({
      available: true,
      readers: [
        { readerId: 1, name: 'Workshop', available: true },
        { readerId: 3, name: 'Hall', available: true },
      ],
    });
    const user = await openBluetoothStep();
    await user.click(within(screen.getByTestId('matter-reader-1')).getByRole('radio'));
    expect(await screen.findByTestId('matter-reader-chosen', {}, SLOW)).toHaveTextContent(DEVICE);
    bluetooth.scanBleReader.mockResolvedValueOnce({ devices: [] });
    await user.click(within(screen.getByTestId('matter-reader-3')).getByRole('radio'));
    await waitFor(() => expect(bluetooth.scanBleReader).toHaveBeenCalledWith(3), SLOW);
    expect(screen.queryByTestId('matter-reader-chosen')).not.toBeInTheDocument();
  });

  it('marks the device that fits a QR code by its full discriminator', async () => {
    bluetooth.scanBleReader.mockResolvedValue({
      devices: [
        { address: DEVICE, addressType: 'random', rssi: -58, discriminator: 3840, vendorId: 1, productId: 2 },
        // Same upper 4 bits: a manual code could not tell these apart, the QR code can.
        {
          address: 'C0:FF:EE:00:00:03',
          addressType: 'random',
          rssi: -60,
          discriminator: 3841,
          vendorId: 1,
          productId: 2,
        },
      ],
    });
    const user = await openBluetoothStep(QR_PAYLOAD);
    await user.click(within(screen.getByTestId('matter-reader-1')).getByRole('radio'));
    const row = await screen.findByTestId(`matter-reader-device-${DEVICE}`, {}, SLOW);
    expect(within(row).getByTestId('matter-reader-device-match')).toBeInTheDocument();
    expect(
      within(screen.getByTestId('matter-reader-device-C0:FF:EE:00:00:03')).queryByTestId('matter-reader-device-match'),
    ).not.toBeInTheDocument();
    expect(await screen.findByTestId('matter-reader-chosen')).toHaveTextContent(DEVICE);
  });

  it('shows only the newest scan', async () => {
    bluetooth.listBleReaders.mockResolvedValue({
      available: true,
      readers: [
        { readerId: 1, name: 'Workshop', available: true },
        { readerId: 3, name: 'Hall', available: true },
      ],
    });
    let late: (value: unknown) => void = () => undefined;
    bluetooth.scanBleReader.mockReturnValueOnce(new Promise((resolve) => (late = resolve)));
    bluetooth.scanBleReader.mockResolvedValueOnce({ devices: [] });
    const user = await openBluetoothStep();
    await user.click(within(screen.getByTestId('matter-reader-1')).getByRole('radio'));
    await user.click(within(screen.getByTestId('matter-reader-3')).getByRole('radio'));
    await waitFor(() => expect(bluetooth.scanBleReader).toHaveBeenCalledTimes(2));
    expect(await screen.findByText(/No Matter device in pairing mode/, {}, SLOW)).toBeInTheDocument();
    late({
      devices: [
        { address: DEVICE, addressType: 'random', rssi: -58, discriminator: fitting, vendorId: 1, productId: 2 },
      ],
    });
    await new Promise((resolve) => setTimeout(resolve, 50));
    expect(screen.queryByTestId(`matter-reader-device-${DEVICE}`)).not.toBeInTheDocument();
    expect(screen.queryByTestId('matter-reader-chosen')).not.toBeInTheDocument();
  });

  it('says what is wrong with the Wi-Fi name and password', async () => {
    const user = await openBluetoothStep();
    await fill(user, 'matter-wifi-ssid-input', 'x'.repeat(33));
    expect(await screen.findByTestId('matter-wifi-ssid-error')).toHaveTextContent('at most 32 bytes');
    await fill(user, 'matter-wifi-passphrase-input', 'short');
    await user.tab();
    expect(await screen.findByText(/Use 8 to 63 characters .* or 64 hex digits/)).toBeInTheDocument();
    const ssid = screen.getByTestId('matter-wifi-ssid-input');
    expect(ssid).toHaveAttribute('data-1p-ignore');
    expect(ssid).toHaveAttribute('data-lpignore', 'true');
    expect(screen.getByTestId('matter-wifi-passphrase-input')).toHaveAttribute('autocomplete', 'off');
  });

  it('masks the Wi-Fi password until shown and never prefills it', async () => {
    const user = await openBluetoothStep();
    const input = screen.getByTestId('matter-wifi-passphrase-input');
    expect(input).toHaveValue('');
    expect(input).toHaveAttribute('type', 'password');
    await user.click(screen.getByTestId('matter-wifi-toggle'));
    expect(screen.getByTestId('matter-wifi-passphrase-input')).toHaveAttribute('type', 'text');
  });
});

describe('the browser path', () => {
  const chromium = (requestDevice: () => Promise<unknown>) => {
    vi.stubGlobal('isSecureContext', true);
    Object.defineProperty(navigator, 'bluetooth', { configurable: true, value: { requestDevice } });
    Object.defineProperty(navigator, 'userAgentData', {
      configurable: true,
      value: { brands: [{ brand: 'Chromium' }] },
    });
  };
  afterEach(() => {
    delete (navigator as { bluetooth?: unknown }).bluetooth;
    delete (navigator as { userAgentData?: unknown }).userAgentData;
  });

  it('opens the chooser filtered to Matter devices and starts with the browser carrier', async () => {
    const device = Object.assign(new EventTarget(), { id: 'abc', name: 'WAGO switch' });
    const requestDevice = vi.fn(async () => device);
    chromium(requestDevice);
    const user = await openBluetoothStep();
    await user.click(screen.getByTestId('matter-browser-choose'));
    expect(requestDevice).toHaveBeenCalledWith({
      filters: [{ serviceData: [{ service: 0xfff6 }] }],
      optionalServices: [0xfff6],
    });
    expect(await screen.findByTestId('matter-browser-chosen')).toHaveTextContent('WAGO switch');
    await fillWifi(user);
    await user.click(screen.getByTestId('matter-bluetooth-start'));
    await waitFor(() =>
      expect(commissioning.startCommissioning).toHaveBeenCalledWith({
        setupCode: MANUAL_11,
        bluetooth: { carrier: 'browser', device: {}, wifi: { ssid: SSID, passphrase: PASSPHRASE } },
      }),
    );
  });

  it.each([
    ['NotFoundError', 'cancelled', 'No device was chosen'],
    ['NotAllowedError', 'denied', 'did not allow Bluetooth'],
  ])('explains a chooser that ends with %s', async (name, problem, text) => {
    chromium(async () => {
      throw new DOMException('no', name);
    });
    const user = await openBluetoothStep();
    await user.click(screen.getByTestId('matter-browser-choose'));
    expect(await screen.findByTestId(`matter-browser-problem-${problem}`)).toHaveTextContent(text);
    expect(screen.getByTestId('matter-bluetooth-start')).toBeDisabled();
  });

  it('warns that a non-Chromium browser with Web Bluetooth is best effort', async () => {
    chromium(async () => undefined);
    Object.defineProperty(navigator, 'userAgentData', { configurable: true, value: undefined });
    await openBluetoothStep();
    expect(screen.getByTestId('matter-browser-best-effort')).toHaveTextContent('not supported');
  });
});

describe('progress and failures of a Bluetooth session', () => {
  it('shows the Bluetooth and Wi-Fi steps while it runs', async () => {
    commissioning.getCurrentSession.mockResolvedValue(session({ step: 'network_setup' }));
    renderMatter('/matter/commissioning');
    expect(await screen.findByTestId('matter-progress-connecting_ble')).toHaveAttribute('data-state', 'done');
    expect(screen.getByTestId('matter-progress-network_setup')).toHaveAttribute('data-state', 'running');
    expect(screen.getByTestId('matter-progress-network_setup')).toHaveTextContent('Joining Wi-Fi');
  });

  it.each([
    ['wifi_failed', undefined, 'could not join the Wi-Fi'],
    ['ble_disconnected', 'disconnected', 'dropped the Bluetooth connection'],
    ['wrong_device', undefined, 'does not belong to this setup code'],
    ['network_unsupported', undefined, 'no Wi-Fi or Ethernet'],
    ['carrier_unavailable', 'reader_busy', 'nothing is queued'],
    ['carrier_unavailable', 'reader_firmware', 'Update it over the air'],
    ['carrier_unavailable', 'reader_access_denied', 'closed for plugins'],
    ['carrier_unavailable', 'out_of_range', 'check the signal (RSSI)'],
    ['carrier_unavailable', 'endpoint_conflict', 'Another plugin'],
    ['carrier_unavailable', 'browser_gone', 'closed, reloaded or signed out'],
    ['pase_failed', undefined, 'or a different device was chosen'],
    ['carrier_unavailable', 'carrier_error', 'The Bluetooth link failed'],
  ])('explains %s (%s)', async (code, carrierReason, text) => {
    commissioning.getCurrentSession.mockResolvedValue(
      session({ state: 'failed', failure: { code, ...(carrierReason ? { carrierReason } : {}) } as never }),
    );
    renderMatter('/matter/commissioning');
    expect(await screen.findByTestId('matter-failure-screen')).toHaveTextContent(text);
  });
});
