// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest';
import { cleanup, configure, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { CommissioningSessionView } from './commissioning/api';
import { rememberWifiName } from './commissioning/bluetooth/wifiNameMemory';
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
/** The same device, its QR code naming both Bluetooth and the IP network. */
const QR_BOTH = 'MT:Y.K90GSY00KA0648G00';
/** The same device, its QR code naming no discovery capability at all. */
const QR_NOTHING = 'MT:Y.K90-Q000KA0648G00';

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
  // The Wi-Fi name lives in page memory for the next device; every test starts as a fresh page.
  rememberWifiName('');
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

/** A network attempt still searching for the device. */
const searching = () => session({ state: 'running', step: 'discovering', bluetooth: undefined });
/** That attempt, cancelled. */
const cancelled = () =>
  session({ state: 'failed', step: 'discovering', failure: { code: 'cancelled' }, bluetooth: undefined });

async function enterCode(code: string) {
  const user = userEvent.setup();
  renderMatter('/devices/new/matter');
  await screen.findByTestId('matter-code-step');
  await waitFor(() => expect(bluetooth.listBleReaders).toHaveBeenCalled());
  await user.type(screen.getByTestId('matter-code-input'), code);
  await user.click(screen.getByTestId('matter-code-start'));
  return user;
}

/**
 * Records whether the failure screen was ever added to the page, even for one frame: the added nodes are checked, as
 * the callbacks are batched and a screen added and removed in the same task is gone by the time one runs.
 */
function watchFailureScreen() {
  const seen = { failure: false };
  const selector = '[data-cy="matter-failure-screen"]';
  const observer = new MutationObserver((records) => {
    for (const node of records.flatMap((record) => [...record.addedNodes])) {
      if (node instanceof Element && (node.matches(selector) || node.querySelector(selector))) seen.failure = true;
    }
  });
  observer.observe(document.body, { childList: true, subtree: true });
  return { seen, stop: () => observer.disconnect() };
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

/** The card the picker shows as chosen: the list's selected option. */
const chosenCard = () => document.querySelector('[data-cy="matter-reader-devices"] [aria-selected="true"]');
const findChosenCard = () => waitFor(() => expect(chosenCard()).not.toBeNull(), SLOW);

/** Chooses a device by clicking its card and waits until the picker shows it as selected. */
async function chooseCard(user: ReturnType<typeof userEvent.setup>, card: HTMLElement) {
  await user.click(card);
  await waitFor(() => expect(card).toHaveAttribute('aria-selected', 'true'), SLOW);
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

/** Fills the Wi-Fi credentials and waits for the start button. */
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
      'The device did not answer on the network, so Attraccess continues over Bluetooth.',
    );
    expect(screen.queryByTestId('matter-failure-screen')).not.toBeInTheDocument();
    expect(commissioning.startCommissioning).toHaveBeenCalledTimes(1);
  });

  it('goes straight to Bluetooth for a QR code that names Bluetooth only, and can search the network instead', async () => {
    commissioning.startCommissioning.mockResolvedValueOnce(notFound());
    const user = await enterCode(QR_PAYLOAD);
    // The heading says it all: no notice to read or acknowledge.
    expect(await screen.findByRole('heading', { name: 'Add over Bluetooth' })).toBeInTheDocument();
    expect(screen.queryByTestId('matter-bluetooth-reason-not_found')).not.toBeInTheDocument();
    expect(commissioning.startCommissioning).not.toHaveBeenCalled();
    expect(screen.queryByTestId('matter-bluetooth-no-carrier')).not.toBeInTheDocument();
    // A device already on the network (or a Thread device) with a BLE-only sticker: the network, without a fallback.
    await user.click(screen.getByTestId('matter-bluetooth-search-network'));
    await waitFor(() => expect(commissioning.startCommissioning).toHaveBeenCalledWith({ setupCode: QR_PAYLOAD }));
    expect(await screen.findByTestId('matter-failure-screen')).toHaveAttribute('data-code', 'device_not_found');
    expect(commissioning.startCommissioning).toHaveBeenCalledTimes(1);
    // Not on the network after all: the code names Bluetooth, so the way back there is offered.
    expect(screen.getByTestId('matter-failure-try-bluetooth')).toBeInTheDocument();
  });

  it.each([
    ['names both Bluetooth and the network', QR_BOTH],
    ['names no discovery capability', QR_NOTHING],
  ])('continues over Bluetooth after the network for a QR code that %s', async (_name, code) => {
    commissioning.startCommissioning.mockResolvedValueOnce(notFound());
    await enterCode(code);
    await waitFor(() => expect(commissioning.startCommissioning).toHaveBeenCalledWith({ setupCode: code }));
    expect(await screen.findByTestId('matter-bluetooth-reason-not_found')).toBeInTheDocument();
    expect(commissioning.startCommissioning).toHaveBeenCalledTimes(1);
  });

  it('continues over Bluetooth when polling finds the attempt ended, without a failure frame', async () => {
    commissioning.startCommissioning.mockResolvedValueOnce(searching());
    commissioning.getSession.mockResolvedValueOnce(searching()).mockResolvedValue(notFound());
    const watch = watchFailureScreen();
    await enterCode(MANUAL_11);
    expect(await screen.findByTestId('matter-progress-step')).toBeInTheDocument();
    expect(await screen.findByTestId('matter-bluetooth-reason-not_found', {}, SLOW)).toBeInTheDocument();
    watch.stop();
    expect(watch.seen.failure).toBe(false);
    expect(document.activeElement).not.toBe(document.body);
    expect(commissioning.startCommissioning).toHaveBeenCalledTimes(1);
  });

  it('ends a cancelled network attempt there, without continuing over Bluetooth', async () => {
    commissioning.startCommissioning.mockResolvedValueOnce(searching());
    commissioning.getSession.mockResolvedValue(searching());
    commissioning.cancelSession.mockResolvedValue(
      session({ state: 'failed', step: 'discovering', failure: { code: 'cancelled' }, bluetooth: undefined }),
    );
    const user = await enterCode(MANUAL_11);
    await user.click(await screen.findByTestId('matter-progress-cancel'));
    await user.click(await screen.findByTestId('matter-progress-cancel-confirm'));
    expect(await screen.findByTestId('matter-failure-screen')).toHaveAttribute('data-code', 'cancelled');
    expect(screen.queryByTestId('matter-bluetooth-step')).not.toBeInTheDocument();
  });

  it('switches to Bluetooth while the network is searched, keeping the code', async () => {
    commissioning.startCommissioning.mockResolvedValueOnce(searching());
    commissioning.getSession.mockResolvedValue(searching());
    // The sidecar only aborts the run: the cancel answers "running", and a later read says cancelled.
    commissioning.cancelSession.mockImplementation(async () => {
      commissioning.getSession.mockResolvedValue(cancelled());
      return searching();
    });
    const user = await enterCode(MANUAL_11);
    expect(await screen.findByTestId('matter-progress-bluetooth-fallback')).toHaveTextContent(
      'If the device is not found within a minute, Attraccess switches to Bluetooth.',
    );
    // One hint only: the fallback line replaces "This can take a few minutes."
    expect(screen.getByTestId('matter-progress-step')).not.toHaveTextContent('This can take a few minutes.');
    await user.click(screen.getByTestId('matter-progress-use-bluetooth'));
    await waitFor(() => expect(commissioning.cancelSession).toHaveBeenCalled());
    // Still running: the offer stays pending instead of being offered again.
    expect(screen.getByTestId('matter-progress-use-bluetooth')).toHaveAttribute('data-pending', 'true');
    expect(await screen.findByTestId('matter-bluetooth-step', {}, SLOW)).toBeInTheDocument();
    expect(screen.queryByTestId('matter-bluetooth-reason-not_found')).not.toBeInTheDocument();
    expect(commissioning.cancelSession).toHaveBeenCalledTimes(1);
    expect(screen.queryByTestId('matter-failure-screen')).not.toBeInTheDocument();
    await user.click(screen.getByTestId('matter-bluetooth-back'));
    expect(await screen.findByTestId('matter-code-input')).toHaveValue(MANUAL_11);
  });

  it('ends on the cancelled screen when Cancel follows a pending switch to Bluetooth', async () => {
    commissioning.startCommissioning.mockResolvedValueOnce(searching());
    commissioning.getSession.mockResolvedValue(searching());
    commissioning.cancelSession.mockResolvedValueOnce(searching()).mockResolvedValueOnce(cancelled());
    const user = await enterCode(MANUAL_11);
    await user.click(await screen.findByTestId('matter-progress-use-bluetooth'));
    await waitFor(() => expect(commissioning.cancelSession).toHaveBeenCalledTimes(1));
    await user.click(screen.getByTestId('matter-progress-cancel'));
    await user.click(await screen.findByTestId('matter-progress-cancel-confirm'));
    expect(await screen.findByTestId('matter-failure-screen')).toHaveAttribute('data-code', 'cancelled');
    expect(screen.queryByTestId('matter-bluetooth-step')).not.toBeInTheDocument();
  });

  it('offers the switch again when the cancellation fails, and falls back as not found later', async () => {
    const { MatterApiError } = await import('./matterApi');
    commissioning.startCommissioning.mockResolvedValueOnce(searching());
    commissioning.getSession.mockResolvedValue(searching());
    commissioning.cancelSession.mockRejectedValueOnce(new MatterApiError('', 0, 'network'));
    const user = await enterCode(MANUAL_11);
    await user.click(await screen.findByTestId('matter-progress-use-bluetooth'));
    await screen.findByTestId('matter-progress-cancel-error');
    await waitFor(() =>
      expect(screen.getByTestId('matter-progress-use-bluetooth')).not.toHaveAttribute('data-pending', 'true'),
    );
    commissioning.getSession.mockResolvedValue(notFound());
    expect(await screen.findByTestId('matter-bluetooth-reason-not_found', {}, SLOW)).toBeInTheDocument();
  });

  it('offers no switch to Bluetooth for a network attempt without a fallback', async () => {
    commissioning.startCommissioning.mockResolvedValueOnce(searching());
    commissioning.getSession.mockResolvedValue(searching());
    await enterCode(QR_NETWORK_ONLY);
    await screen.findByTestId('matter-progress-step');
    expect(screen.queryByTestId('matter-progress-use-bluetooth')).not.toBeInTheDocument();
    expect(screen.queryByTestId('matter-progress-bluetooth-fallback')).not.toBeInTheDocument();
  });

  it('offers to try over Bluetooth after a reload lost the fallback; the code is entered again', async () => {
    // The page reattaches to the running network attempt, which then ends without finding the device.
    commissioning.getCurrentSession.mockResolvedValue(searching());
    commissioning.getSession.mockResolvedValue(notFound());
    const user = userEvent.setup();
    renderMatter('/devices/new/matter');
    await user.click(await screen.findByTestId('matter-failure-try-bluetooth', {}, SLOW));
    expect(await screen.findByTestId('matter-code-bluetooth-next')).toBeInTheDocument();
    expect(screen.getByTestId('matter-code-input')).toHaveValue('');
    await user.type(screen.getByTestId('matter-code-input'), QR_NETWORK_ONLY);
    await user.click(screen.getByTestId('matter-code-start'));
    expect(await screen.findByTestId('matter-bluetooth-reason-not_found')).toBeInTheDocument();
    expect(commissioning.startCommissioning).not.toHaveBeenCalled();
  });

  it('shows the failure for a QR code that names only the network, with no Bluetooth step', async () => {
    commissioning.startCommissioning.mockResolvedValueOnce(notFound());
    await enterCode(QR_NETWORK_ONLY);
    expect(await screen.findByTestId('matter-failure-screen')).toHaveAttribute('data-code', 'device_not_found');
    expect(screen.queryByTestId('matter-bluetooth-step')).not.toBeInTheDocument();
    // The code rules Bluetooth out: the device does not advertise there, so trying it would lead nowhere.
    expect(screen.queryByTestId('matter-failure-try-bluetooth')).not.toBeInTheDocument();
  });

  it('shows any other failure of the network attempt as before', async () => {
    commissioning.startCommissioning.mockResolvedValueOnce(
      session({ state: 'failed', step: 'pase', failure: { code: 'pase_failed' } as never, bluetooth: null }),
    );
    await enterCode(MANUAL_11);
    expect(await screen.findByTestId('matter-failure-screen')).toHaveAttribute('data-code', 'pase_failed');
    expect(screen.queryByTestId('matter-bluetooth-step')).not.toBeInTheDocument();
  });

  it('sets up no Bluetooth fallback when nothing here can carry it', async () => {
    bluetooth.listBleReaders.mockResolvedValue({
      available: true,
      readers: [{ readerId: 2, name: 'Office', available: false }],
    });
    commissioning.startCommissioning.mockResolvedValueOnce(notFound());
    await enterCode(MANUAL_11);
    expect(await screen.findByTestId('matter-failure-screen')).toHaveAttribute('data-code', 'device_not_found');
    expect(screen.queryByTestId('matter-bluetooth-step')).not.toBeInTheDocument();
    expect(screen.queryByTestId('matter-failure-try-bluetooth')).not.toBeInTheDocument();
  });

  it('explains a dead end on the Bluetooth step and offers the network instead', async () => {
    bluetooth.listBleReaders.mockResolvedValue({ available: true, readers: [] });
    commissioning.startCommissioning.mockResolvedValueOnce(searching());
    commissioning.getSession.mockResolvedValue(searching());
    const user = await enterCode(QR_PAYLOAD);
    const noCarrier = await screen.findByTestId('matter-bluetooth-no-carrier');
    // jsdom is no secure context: the page says what to ask for, in plain words.
    expect(noCarrier).toHaveTextContent('needs the secure address of Attraccess');
    expect(noCarrier).not.toHaveTextContent('https://');
    // No reader is set up: the text above already says to use one, so no second notice repeats it.
    expect(screen.queryByTestId('matter-reader-none')).not.toBeInTheDocument();
    // Nothing that cannot work is shown: no Wi-Fi fields, no start.
    expect(screen.queryByTestId('matter-wifi')).not.toBeInTheDocument();
    expect(screen.queryByTestId('matter-bluetooth-start')).not.toBeInTheDocument();
    await user.click(screen.getByTestId('matter-bluetooth-search-network'));
    await waitFor(() => expect(commissioning.startCommissioning).toHaveBeenCalledWith({ setupCode: QR_PAYLOAD }));
    // Without a fallback, the progress offers no switch to Bluetooth.
    await screen.findByTestId('matter-progress-step');
    expect(screen.queryByTestId('matter-progress-use-bluetooth')).not.toBeInTheDocument();
  });

  it.each([
    [
      'its readers are all offline',
      { available: true, readers: [{ readerId: 2, name: 'Office', available: false }] },
      'matter-reader-none-available',
      'No Attractap is reachable right now.',
    ],
    [
      'its reader list could not be read',
      { available: true, readers: [], readersError: 'carrier_reader_offline' },
      'matter-reader-list-error',
      'The Attractap is offline.',
    ],
  ])('says so at a dead end when %s', async (_name, readers, testId, text) => {
    bluetooth.listBleReaders.mockResolvedValue(readers);
    await enterCode(QR_PAYLOAD);
    expect(await screen.findByTestId('matter-bluetooth-no-carrier')).toBeInTheDocument();
    expect(screen.getByTestId(testId)).toHaveTextContent(text);
    expect(screen.queryByTestId('matter-wifi')).not.toBeInTheDocument();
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
    renderMatter('/devices/new/matter');
    await screen.findByTestId('matter-code-step');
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
  it('uses the only available reader, scans it and picks the device that fits, so only Wi-Fi is left', async () => {
    const user = await openBluetoothStep();
    // jsdom has no Web Bluetooth: the reader carries the link, named, with nothing to switch to.
    expect(screen.getByTestId('matter-bluetooth-carrier')).toHaveAttribute('data-carrier', 'reader');
    expect(screen.queryByTestId('matter-bluetooth-carrier-switch')).not.toBeInTheDocument();
    // One reader is available (the other is offline): it is used and scanned without a choice.
    expect(screen.getByTestId('matter-bluetooth-carrier')).toHaveTextContent(
      'Connects through the Attractap “Workshop”.',
    );
    expect(screen.queryByTestId('matter-reader-choice')).not.toBeInTheDocument();
    await waitFor(() => expect(bluetooth.scanBleReader).toHaveBeenCalledWith(1), SLOW);
    const row = await screen.findByTestId(`matter-reader-device-${DEVICE}`, {}, SLOW);
    expect(within(row).getByTestId('matter-reader-device-match')).toHaveTextContent('Matches the code');
    expect(row).toHaveAttribute('aria-selected', 'true');
    expect(row).toHaveTextContent('Strong');
    expect(row).toHaveTextContent('Found by Workshop');
    expect(screen.queryByRole('radio', { name: /C0:FF/ })).not.toBeInTheDocument();
    expect(within(screen.getByTestId('matter-reader-devices')).queryByRole('checkbox')).not.toBeInTheDocument();
    const other = screen.getByTestId('matter-reader-device-C0:FF:EE:00:00:02');
    expect(within(other).queryByTestId('matter-reader-device-match')).not.toBeInTheDocument();
    expect(other).toHaveTextContent('Medium');
    // No technical identifiers in the list.
    expect(screen.getByTestId('matter-reader-devices')).not.toHaveTextContent(/0x|dBm|RSSI|Discriminator/);

    expect(screen.getByTestId('matter-bluetooth-start')).toBeDisabled();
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
    expect(await screen.findByTestId('matter-reader-scan-error')).toHaveTextContent('The Attractap is busy.');
    await user.click(screen.getByTestId('matter-reader-scan'));
    await screen.findByTestId(`matter-reader-device-${DEVICE}`);
  });

  it('holds back a chosen device that does not fit the code, as the browser path does', async () => {
    bluetooth.scanBleReader.mockResolvedValue({
      devices: [{ address: DEVICE, addressType: 'random', rssi: -58, discriminator: 0x123, vendorId: 1, productId: 2 }],
    });
    const user = await openBluetoothStep();
    const row = await screen.findByTestId(`matter-reader-device-${DEVICE}`, {}, SLOW);
    expect(screen.queryByTestId('matter-reader-mismatch')).not.toBeInTheDocument();
    await chooseCard(user, row);
    expect(await screen.findByTestId('matter-reader-mismatch')).toHaveTextContent(
      'This does not look like the device the code belongs to.',
    );
    await fill(user, 'matter-wifi-ssid-input', SSID);
    await fill(user, 'matter-wifi-passphrase-input', PASSPHRASE);
    expect(screen.getByTestId('matter-bluetooth-start')).toBeDisabled();
    await user.keyboard('{Enter}');
    // Only the network attempt before the Bluetooth step was started.
    expect(commissioning.startCommissioning).toHaveBeenCalledTimes(1);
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
    // Two available readers: the person picks one; nothing is scanned before.
    expect(screen.getByTestId('matter-bluetooth-carrier')).toHaveTextContent('Connects through an Attractap.');
    expect(bluetooth.scanBleReader).not.toHaveBeenCalled();
    await user.click(within(screen.getByTestId('matter-reader-1')).getByRole('radio'));
    await findChosenCard();
    // The other reader finds the same device, but not fitting the code: the choice is dropped, not carried over.
    bluetooth.scanBleReader.mockResolvedValueOnce({
      devices: [{ address: DEVICE, addressType: 'random', rssi: -58, discriminator: 0x123, vendorId: 1, productId: 2 }],
    });
    await user.click(within(screen.getByTestId('matter-reader-3')).getByRole('radio'));
    await waitFor(() => expect(bluetooth.scanBleReader).toHaveBeenCalledWith(3), SLOW);
    const card = await screen.findByTestId(`matter-reader-device-${DEVICE}`, {}, SLOW);
    expect(card).toHaveTextContent('Found by Hall');
    expect(card).toHaveAttribute('aria-selected', 'false');
    expect(chosenCard()).toBeNull();
  });

  it('keeps a device picked while Search again runs, even when the new scan finds one that fits', async () => {
    const OTHER = 'C0:FF:EE:00:00:09';
    const twoFitting = {
      devices: [
        { address: DEVICE, addressType: 'random', rssi: -58, discriminator: fitting, vendorId: 1, productId: 2 },
        { address: OTHER, addressType: 'random', rssi: -60, discriminator: fitting, vendorId: 1, productId: 2 },
      ],
    };
    bluetooth.scanBleReader.mockResolvedValueOnce(twoFitting);
    const user = await openBluetoothStep();
    const other = await screen.findByTestId(`matter-reader-device-${OTHER}`, {}, SLOW);
    // Two fit: nothing is chosen for the person.
    expect(chosenCard()).toBeNull();
    let finish: (value: unknown) => void = () => undefined;
    bluetooth.scanBleReader.mockReturnValueOnce(new Promise((resolve) => (finish = resolve)));
    await user.click(screen.getByTestId('matter-reader-scan'));
    await chooseCard(user, other);
    finish({
      devices: [
        { address: DEVICE, addressType: 'random', rssi: -58, discriminator: fitting, vendorId: 1, productId: 2 },
        { address: OTHER, addressType: 'random', rssi: -60, discriminator: 0x123, vendorId: 1, productId: 2 },
      ],
    });
    await waitFor(() => expect(screen.getByTestId('matter-reader-scan')).not.toHaveAttribute('data-pending'), SLOW);
    expect(chosenCard()).toHaveAttribute('data-cy', `matter-reader-device-${OTHER}`);
  });

  it('keeps the found devices in view while Search again runs', async () => {
    const user = await openBluetoothStep();
    await findChosenCard();
    const card = chosenCard();
    let finish: (value: unknown) => void = () => undefined;
    bluetooth.scanBleReader.mockReturnValueOnce(new Promise((resolve) => (finish = resolve)));
    await user.click(screen.getByTestId('matter-reader-scan'));
    await waitFor(() => expect(screen.getByTestId('matter-reader-scan')).toHaveAttribute('data-pending', 'true'));
    expect(card).toBeInTheDocument();
    expect(card).toHaveAttribute('aria-selected', 'true');
    finish({
      devices: [
        { address: DEVICE, addressType: 'random', rssi: -58, discriminator: fitting, vendorId: 1, productId: 2 },
      ],
    });
    await waitFor(() => expect(screen.getByTestId('matter-reader-scan')).not.toHaveAttribute('data-pending'), SLOW);
    expect(chosenCard()).toHaveAttribute('data-cy', `matter-reader-device-${DEVICE}`);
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
    await openBluetoothStep(QR_PAYLOAD);
    const row = await screen.findByTestId(`matter-reader-device-${DEVICE}`, {}, SLOW);
    expect(within(row).getByTestId('matter-reader-device-match')).toBeInTheDocument();
    expect(
      within(screen.getByTestId('matter-reader-device-C0:FF:EE:00:00:03')).queryByTestId('matter-reader-device-match'),
    ).not.toBeInTheDocument();
    await waitFor(() => expect(row).toHaveAttribute('aria-selected', 'true'), SLOW);
  });

  it('lists the devices strongest first, unknown last, and scrolls a long list inside a fixed height', async () => {
    const device = (n: number, rssi?: number, name?: string) => ({
      address: `C0:FF:EE:01:00:${String(n).padStart(2, '0')}`,
      addressType: 'random',
      ...(rssi === undefined ? {} : { rssi }),
      ...(name ? { name } : {}),
      discriminator: 0x123,
      vendorId: 1,
      productId: 2,
    });
    const found = [
      device(1),
      device(2, -90),
      device(3, -50, 'Zeta'),
      device(4, -50, 'Alpha'),
      ...Array.from({ length: 8 }, (_, i) => device(10 + i, -70 - i)),
    ];
    bluetooth.scanBleReader.mockResolvedValue({ devices: found });
    await openBluetoothStep();
    const list = await screen.findByTestId('matter-reader-devices', {}, SLOW);
    const order = within(list)
      .getAllByRole('option')
      .map((card) => card.getAttribute('data-cy'));
    expect(order[0]).toBe('matter-reader-device-C0:FF:EE:01:00:04');
    expect(order[1]).toBe('matter-reader-device-C0:FF:EE:01:00:03');
    expect(order.at(-1)).toBe('matter-reader-device-C0:FF:EE:01:00:01');
    expect(order).toHaveLength(12);
    // The device without a signal value says so in words.
    expect(within(list).getAllByRole('option').at(-1)).toHaveTextContent('Signal: Unknown');
    // A visible caption names the grid.
    expect(screen.getByRole('listbox', { name: 'Devices near the Attractap' })).toBe(list);
    expect(list.style.maxHeight).toBe('min(36rem, 60dvh)');
  });

  it('picks a device by clicking its card', async () => {
    bluetooth.scanBleReader.mockResolvedValue({
      devices: [{ address: DEVICE, addressType: 'random', rssi: -90, discriminator: 0x123, vendorId: 1, productId: 2 }],
    });
    const user = await openBluetoothStep();
    const row = await screen.findByTestId(`matter-reader-device-${DEVICE}`, {}, SLOW);
    expect(row).toHaveTextContent('Weak');
    await user.click(within(row).getByText(DEVICE));
    await waitFor(() => expect(row).toHaveAttribute('aria-selected', 'true'), SLOW);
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
    expect(await screen.findByText(/No device in pairing mode found/, {}, SLOW)).toBeInTheDocument();
    late({
      devices: [
        { address: DEVICE, addressType: 'random', rssi: -58, discriminator: fitting, vendorId: 1, productId: 2 },
      ],
    });
    await new Promise((resolve) => setTimeout(resolve, 50));
    expect(screen.queryByTestId(`matter-reader-device-${DEVICE}`)).not.toBeInTheDocument();
    expect(chosenCard()).toBeNull();
  });

  it('says what is wrong with the Wi-Fi name and password', async () => {
    const user = await openBluetoothStep();
    await fill(user, 'matter-wifi-ssid-input', 'x'.repeat(33));
    expect(await screen.findByTestId('matter-wifi-ssid-error')).toHaveTextContent('The name is too long.');
    await fill(user, 'matter-wifi-passphrase-input', 'short');
    await user.tab();
    expect(
      await screen.findByText('Use 8 to 63 characters, or leave it empty for an open network.'),
    ).toBeInTheDocument();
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

  it('prefills the Wi-Fi name used last on this page, never the password, and keeps neither in storage', async () => {
    const setItem = vi.spyOn(Storage.prototype, 'setItem');
    // Network attempts find nothing; the Bluetooth attempt fails. The next attempt on this page keeps the network name.
    const wifiFailed = session({ state: 'failed', step: 'network_setup', failure: { code: 'wifi_failed' } as never });
    commissioning.startCommissioning.mockReset();
    commissioning.startCommissioning.mockImplementation(async (request: { bluetooth?: unknown }) =>
      request.bluetooth ? wifiFailed : notFound(),
    );
    const user = await enterCode(MANUAL_11);
    await screen.findByTestId('matter-bluetooth-step', {}, SLOW);
    await findChosenCard();
    await fillWifi(user);
    commissioning.getSession.mockResolvedValue(wifiFailed);
    await user.click(screen.getByTestId('matter-bluetooth-start'));
    await user.click(await screen.findByTestId('matter-failure-again', {}, SLOW));
    await user.type(await screen.findByTestId('matter-code-input'), MANUAL_11);
    await user.click(screen.getByTestId('matter-code-start'));
    await screen.findByTestId('matter-bluetooth-step', {}, SLOW);
    expect(screen.getByTestId('matter-wifi-ssid-input')).toHaveValue(SSID);
    expect(screen.getByTestId('matter-wifi-passphrase-input')).toHaveValue('');
    expect(setItem.mock.calls.flat().join(' ')).not.toMatch(new RegExp(`${SSID}|${PASSPHRASE}`));
  });

  it('forgets the Wi-Fi name when the page is left, so the next person signing in on this tab starts empty', async () => {
    const user = await openBluetoothStep();
    await findChosenCard();
    await fillWifi(user);
    await user.click(screen.getByTestId('matter-bluetooth-start'));
    await waitFor(() => expect(commissioning.startCommissioning).toHaveBeenCalledTimes(2), SLOW);
    cleanup();
    await openBluetoothStep();
    expect(screen.getByTestId('matter-wifi-ssid-input')).toHaveValue('');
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

  it('starts as soon as a device is chosen: Wi-Fi, then one button that opens the chooser', async () => {
    const device = Object.assign(new EventTarget(), { id: 'abc', name: 'WAGO switch' });
    const requestDevice = vi.fn(async () => device);
    chromium(requestDevice);
    const user = await openBluetoothStep();
    // This browser is used; a reader is available too, so the other way is one secondary click away.
    expect(screen.getByTestId('matter-bluetooth-carrier')).toHaveTextContent('Connects through this browser.');
    expect(screen.getByTestId('matter-bluetooth-carrier-switch')).toHaveTextContent('Use an Attractap instead');
    const start = screen.getByTestId('matter-bluetooth-start');
    expect(start).toHaveTextContent('Choose device and add');
    expect(start).toBeDisabled();
    await fillWifi(user);
    await user.click(start);
    expect(requestDevice).toHaveBeenCalledWith({
      filters: [{ serviceData: [{ service: 0xfff6 }] }],
      optionalServices: [0xfff6],
    });
    await waitFor(() =>
      expect(commissioning.startCommissioning).toHaveBeenCalledWith({
        setupCode: MANUAL_11,
        bluetooth: { carrier: 'browser', device: {}, wifi: { ssid: SSID, passphrase: PASSPHRASE } },
      }),
    );
  });

  it.each([
    ['NotFoundError', 'cancelled', 'No device was chosen.'],
    ['NotAllowedError', 'denied', 'Bluetooth is blocked for this site.'],
  ])('explains a chooser that ends with %s, and starts nothing', async (name, problem, text) => {
    chromium(async () => {
      throw new DOMException('no', name);
    });
    const user = await openBluetoothStep();
    await fillWifi(user);
    await user.click(screen.getByTestId('matter-bluetooth-start'));
    expect(await screen.findByTestId(`matter-browser-problem-${problem}`)).toHaveTextContent(text);
    expect(commissioning.startCommissioning).toHaveBeenCalledTimes(1);
  });

  it('while the chooser is open, neither Back nor the network can be chosen, and leaving starts nothing', async () => {
    let choose: (device: unknown) => void = () => undefined;
    const device = Object.assign(new EventTarget(), { id: 'abc', name: 'WAGO switch' });
    chromium(() => new Promise((resolve) => (choose = resolve)));
    const user = await openBluetoothStep();
    await fillWifi(user);
    await user.click(screen.getByTestId('matter-bluetooth-start'));
    expect(screen.getByTestId('matter-bluetooth-back')).toBeDisabled();
    cleanup();
    choose(device);
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(commissioning.startCommissioning).toHaveBeenCalledTimes(1);
  });

  it('holds back a chosen device the code does not belong to', async () => {
    const device = Object.assign(new EventTarget(), {
      id: 'abc',
      name: 'Other',
      watchAdvertisements: vi.fn(async function (this: EventTarget) {
        const serviceData = new Map([
          ['0000fff6-0000-1000-8000-00805f9b34fb', new DataView(new Uint8Array([0, 0x23, 0x01, 1, 0, 2, 0, 0]).buffer)],
        ]);
        queueMicrotask(() => this.dispatchEvent(Object.assign(new Event('advertisementreceived'), { serviceData })));
      }),
    });
    chromium(async () => device);
    const user = await openBluetoothStep();
    await fillWifi(user);
    await user.click(screen.getByTestId('matter-bluetooth-start'));
    expect(await screen.findByTestId('matter-browser-mismatch', {}, SLOW)).toHaveTextContent(
      'This does not look like the device the code belongs to.',
    );
    expect(commissioning.startCommissioning).toHaveBeenCalledTimes(1);
  });

  it('still goes to Bluetooth when the reader list failed, with this browser chosen and no switch to a reader', async () => {
    chromium(async () => undefined);
    bluetooth.listBleReaders.mockResolvedValue({
      available: true,
      readers: [],
      readersError: 'carrier_reader_offline',
    });
    await enterCode(QR_PAYLOAD);
    await screen.findByTestId('matter-bluetooth-step');
    expect(screen.getByTestId('matter-bluetooth-carrier')).toHaveAttribute('data-carrier', 'browser');
    expect(screen.queryByTestId('matter-bluetooth-no-carrier')).not.toBeInTheDocument();
    // No reader can be used: no switch that leads nowhere.
    expect(screen.queryByTestId('matter-bluetooth-carrier-switch')).not.toBeInTheDocument();
  });

  it('shows the running scan, not "busy", when the reader is chosen again while it scans', async () => {
    const { MatterApiError } = await import('./matterApi');
    chromium(async () => undefined);
    let finish: (value: unknown) => void = () => undefined;
    // The reader holds one job: a second scan while the first runs is refused as busy.
    bluetooth.scanBleReader
      .mockReturnValueOnce(new Promise((resolve) => (finish = resolve)))
      .mockRejectedValue(new MatterApiError('busy', 409, 'carrier_reader_busy'));
    const user = await openBluetoothStep();
    await user.click(screen.getByTestId('matter-bluetooth-carrier-switch'));
    await waitFor(() => expect(bluetooth.scanBleReader).toHaveBeenCalledTimes(1), SLOW);
    // Back to this browser and to the reader again: the picker mounts anew while its scan still runs.
    await user.click(screen.getByTestId('matter-bluetooth-carrier-switch'));
    await user.click(screen.getByTestId('matter-bluetooth-carrier-switch'));
    finish({
      devices: [
        { address: DEVICE, addressType: 'random', rssi: -58, discriminator: fitting, vendorId: 1, productId: 2 },
      ],
    });
    expect(await screen.findByTestId(`matter-reader-device-${DEVICE}`, {}, SLOW)).toBeInTheDocument();
    expect(screen.queryByTestId('matter-reader-scan-error')).not.toBeInTheDocument();
    expect(bluetooth.scanBleReader).toHaveBeenCalledTimes(1);
  });

  it('warns that a non-Chromium browser with Web Bluetooth is best effort', async () => {
    chromium(async () => undefined);
    Object.defineProperty(navigator, 'userAgentData', { configurable: true, value: undefined });
    await openBluetoothStep();
    expect(screen.getByTestId('matter-browser-best-effort')).toHaveTextContent(
      'This browser may not work. Chrome or Edge work best.',
    );
  });
});

describe('progress and failures of a Bluetooth session', () => {
  it('shows the Bluetooth and Wi-Fi steps while it runs', async () => {
    commissioning.getCurrentSession.mockResolvedValue(session({ step: 'network_setup' }));
    renderMatter('/devices/new/matter');
    expect(await screen.findByTestId('matter-progress-connecting_ble')).toHaveAttribute('data-state', 'done');
    expect(screen.getByTestId('matter-progress-network_setup')).toHaveAttribute('data-state', 'running');
    expect(screen.getByTestId('matter-progress-network_setup')).toHaveTextContent('Connecting it to Wi-Fi');
  });

  it.each([
    ['wifi_failed', undefined, 'most devices need a 2.4 GHz network'],
    ['ble_disconnected', 'disconnected', 'The device ended the Bluetooth connection.'],
    ['wrong_device', undefined, 'choose the device the code belongs to'],
    ['network_unsupported', undefined, 'neither Wi-Fi nor a network cable'],
    ['carrier_unavailable', 'reader_busy', 'The Attractap was busy.'],
    ['carrier_unavailable', 'reader_firmware', 'Ask an administrator to update Attraccess'],
    ['carrier_unavailable', 'reader_access_denied', 'no longer allows plugins to use Bluetooth'],
    ['carrier_unavailable', 'out_of_range', 'out of range'],
    ['carrier_unavailable', 'endpoint_conflict', 'Another plugin'],
    ['carrier_unavailable', 'browser_gone', 'This tab was closed or reloaded.'],
    ['pase_failed', undefined, 'and that you chose the right device'],
    ['carrier_unavailable', 'carrier_error', 'Put the device back into pairing mode'],
  ])('explains %s (%s)', async (code, carrierReason, text) => {
    commissioning.getCurrentSession.mockResolvedValue(
      session({ state: 'failed', failure: { code, ...(carrierReason ? { carrierReason } : {}) } as never }),
    );
    renderMatter('/devices/new/matter');
    expect(await screen.findByTestId('matter-failure-screen')).toHaveTextContent(text);
  });
});
