// @vitest-environment jsdom
import { PluginApiError } from '@attraccess/plugins-frontend-sdk';
import { useTranslationState } from '@attraccess/plugins-frontend-ui';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import {
  createBridge,
  discover,
  getPairing,
  listBridges,
  listMqttServers,
  renameDevice,
  startPairing,
  stopPairing,
  type Bridge,
  type Pairing,
  type PairingDevice,
} from '../api';
import { AddZigbeeDevice } from './AddZigbeeDevice';

vi.mock('../api', async (original) => ({
  ...(await original<typeof import('../api')>()),
  createBridge: vi.fn(),
  discover: vi.fn(),
  getPairing: vi.fn(),
  listBridges: vi.fn(),
  listMqttServers: vi.fn(),
  renameDevice: vi.fn(),
  startPairing: vi.fn(),
  stopPairing: vi.fn(),
}));

const bridge: Bridge = {
  id: 1,
  name: null,
  mqttServerId: 3,
  baseTopic: 'zigbee2mqtt',
  status: 'online',
  version: '2.14.4',
  coordinator: null,
  deviceCount: 0,
  groupCount: 0,
  pairingOpen: false,
  deviceIds: [],
};
const joined = (patch: Partial<PairingDevice>): PairingDevice => ({
  deviceId: '0x00124b0001',
  status: 'ready',
  name: '0x00124b0001',
  manufacturer: 'Acme',
  model: 'Plug 1',
  description: null,
  suggestedName: 'Plug 1',
  joinedAt: 2000,
  ...patch,
});
const open = (devices: PairingDevice[], remainingSeconds = 221): Pairing => ({
  open: true,
  remainingSeconds,
  since: 1000,
  devices,
});
const closed = (devices: PairingDevice[] = []): Pairing => ({ open: false, remainingSeconds: 0, since: 1000, devices });
const later = { timeout: 4000 };

const onAdded = vi.fn();
const onCancel = vi.fn();
const show = () =>
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <MemoryRouter>
        <AddZigbeeDevice onAdded={onAdded} onCancel={onCancel} />
      </MemoryRouter>
    </QueryClientProvider>,
  );
const press = async (name: string | RegExp) => fireEvent.click(await screen.findByRole('button', { name }));

beforeEach(() => {
  vi.resetAllMocks();
  vi.mocked(listBridges).mockResolvedValue([bridge]);
  vi.mocked(listMqttServers).mockResolvedValue([{ id: 3, name: 'Workshop broker' }]);
  vi.mocked(startPairing).mockResolvedValue({ since: 1000 });
  vi.mocked(stopPairing).mockResolvedValue(undefined);
  vi.mocked(renameDevice).mockResolvedValue(undefined);
});
afterEach(cleanup);

it('connects to a Zigbee2MQTT it found', async () => {
  vi.mocked(listBridges).mockResolvedValue([]);
  vi.mocked(discover).mockResolvedValue({
    found: [{ mqttServerId: 3, baseTopic: 'home/zigbee', version: '2.14.4', deviceCount: 4 }],
    unreachable: [],
  });
  vi.mocked(createBridge).mockResolvedValue(bridge);
  show();
  expect(await screen.findByText('Workshop broker · home/zigbee', undefined, { timeout: 5000 })).toBeTruthy();
  expect(screen.getByText('Zigbee2MQTT 2.14.4 · 4 devices')).toBeTruthy();
  await press('Connect');
  await waitFor(() =>
    expect(vi.mocked(createBridge).mock.calls[0][0]).toEqual({ mqttServerId: 3, baseTopic: 'home/zigbee' }),
  );
});

it('names the servers it cannot reach, one or several', async () => {
  vi.mocked(listBridges).mockResolvedValue([]);
  vi.mocked(discover).mockResolvedValue({ found: [], unreachable: [3] });
  show();
  expect(await screen.findByText('This MQTT server cannot be reached: Workshop broker')).toBeTruthy();
  vi.mocked(discover).mockResolvedValue({ found: [], unreachable: [3, 4] });
  await press('Search again');
  expect(await screen.findByText('These MQTT servers cannot be reached: Workshop broker, #4')).toBeTruthy();
});

it('says so and links to the setup when there is no MQTT server', async () => {
  vi.mocked(listBridges).mockResolvedValue([]);
  vi.mocked(listMqttServers).mockResolvedValue([]);
  show();
  const link = await screen.findByRole('link', { name: 'Set up an MQTT server' });
  expect(link.getAttribute('href')).toBe('/devices/mqtt/servers/new');
  expect(discover).not.toHaveBeenCalled();
});

it('pairs a device, renames it and opens it, closing the window', async () => {
  vi.mocked(getPairing).mockResolvedValue(open([joined({})]));
  show();
  await press('Start pairing');
  expect(await screen.findByText('Pairing is open · 3:41 left')).toBeTruthy();
  const name = await screen.findByLabelText<HTMLInputElement>('Name');
  expect(name.value).toBe('Plug 1');
  fireEvent.change(name, { target: { value: 'Lathe plug' } });
  await press('Save and open');
  await waitFor(() => expect(onAdded).toHaveBeenCalledWith('0x00124b0001'));
  expect(renameDevice).toHaveBeenCalledWith('0x00124b0001', 'Lathe plug');
  expect(stopPairing).toHaveBeenCalledWith(1);
});

it('shows every device that joins, also one that failed', async () => {
  vi.mocked(getPairing).mockResolvedValue(
    open([joined({ status: 'interviewing' }), joined({ deviceId: '0x00124b0002', status: 'failed' })]),
  );
  show();
  await press('Start pairing');
  expect(await screen.findByText('Reading what it can do…')).toBeTruthy();
  expect(screen.getByText(/could not read this device/)).toBeTruthy();
});

it('offers another try when nothing joined in time', async () => {
  vi.mocked(getPairing).mockResolvedValueOnce(open([], 1)).mockResolvedValue(closed());
  show();
  await press('Start pairing');
  expect(await screen.findByText('No device joined in time.', undefined, later)).toBeTruthy();
  await press('Try again');
  await waitFor(() => expect(startPairing).toHaveBeenCalledTimes(2));
});

it('closes the window when the user stops or leaves', async () => {
  vi.mocked(getPairing).mockResolvedValue(open([]));
  show();
  await press('Start pairing');
  await press('Stop pairing');
  await waitFor(() => expect(stopPairing).toHaveBeenCalledWith(1));
  await press('Cancel');
  expect(onCancel).toHaveBeenCalled();
});

it('does not start pairing on an installation that is offline', async () => {
  vi.mocked(listBridges).mockResolvedValue([{ ...bridge, status: 'offline' }]);
  show();
  const start = await screen.findByRole('button', { name: 'Start pairing' });
  expect(start.hasAttribute('disabled')).toBe(true);
});

it('says that pairing is closed, not that time ran out, after it was stopped', async () => {
  vi.mocked(getPairing).mockResolvedValueOnce(open([])).mockResolvedValue(closed());
  show();
  await press('Start pairing');
  await press('Stop pairing');
  expect(await screen.findByText('Pairing is closed.', undefined, later)).toBeTruthy();
  expect(screen.queryByText('No device joined in time.')).toBeNull();
});

it('says why when Zigbee2MQTT goes away while pairing, and offers no other try then', async () => {
  vi.mocked(getPairing).mockResolvedValueOnce(open([])).mockResolvedValue(closed());
  vi.mocked(listBridges)
    .mockResolvedValueOnce([bridge])
    .mockResolvedValue([{ ...bridge, status: 'offline' }]);
  show();
  await press('Start pairing');
  const reason = 'This installation cannot pair now: Zigbee2MQTT is offline';
  expect(await screen.findByText(reason, undefined, { timeout: 8000 })).toBeTruthy();
  expect(screen.queryByText('No device joined in time.')).toBeNull();
  expect(screen.getByRole('button', { name: 'Try again' }).hasAttribute('disabled')).toBe(true);
}, 10_000);

it('shows a window that is open already, with who joined it', async () => {
  vi.mocked(listBridges).mockResolvedValue([{ ...bridge, pairingOpen: true }]);
  vi.mocked(getPairing).mockResolvedValue(open([joined({})]));
  show();
  expect(await screen.findByText('Pairing is open · 3:41 left')).toBeTruthy();
  expect(screen.getByRole('button', { name: 'Stop pairing' })).toBeTruthy();
  expect(await screen.findByLabelText('Name')).toBeTruthy();
  expect(screen.queryByRole('button', { name: 'Start pairing' })).toBeNull();
  expect(getPairing).toHaveBeenNthCalledWith(1, 1, undefined);
  await waitFor(() => expect(getPairing).toHaveBeenCalledWith(1, 1000), later);
  expect(startPairing).not.toHaveBeenCalled();
});

it('does not offer a device again that was put aside, until it joins again', async () => {
  vi.mocked(getPairing).mockResolvedValue(closed([joined({})]));
  show();
  await press('Start pairing');
  await press('Pair another');
  await waitFor(() => expect(startPairing).toHaveBeenCalledTimes(2));
  await press('Try again');
  await waitFor(() => expect(startPairing).toHaveBeenCalledTimes(3));
  expect(screen.queryByLabelText('Name')).toBeNull();
  // Another instance of the API heard the same join a moment later.
  vi.mocked(getPairing).mockResolvedValue(open([joined({ joinedAt: 2010 })]));
  expect(await screen.findByText('Waiting for a device…', undefined, later)).toBeTruthy();
  vi.mocked(getPairing).mockResolvedValue(open([joined({ joinedAt: 60_000 })]));
  expect(await screen.findByLabelText('Name', undefined, later)).toBeTruthy();
}, 15_000);

it('keeps the other devices when one of several is saved, and tells them apart by address', async () => {
  vi.mocked(getPairing).mockResolvedValue(
    open([joined({}), joined({ deviceId: '0x00124b0002', suggestedName: 'Plug 1 2' })]),
  );
  show();
  await press('Start pairing');
  expect(await screen.findByText('Address: 0x00124b0001')).toBeTruthy();
  expect(screen.getByText('Address: 0x00124b0002')).toBeTruthy();
  expect(screen.queryByRole('button', { name: 'Save and open' })).toBeNull();
  fireEvent.click(screen.getAllByRole('button', { name: 'Save' })[0]);
  await waitFor(() => expect(screen.queryByText('Address: 0x00124b0001')).toBeNull());
  expect(renameDevice).toHaveBeenCalledWith('0x00124b0001', 'Plug 1');
  expect(onAdded).not.toHaveBeenCalled();
  expect(stopPairing).not.toHaveBeenCalled();
  await press('Save and open');
  await waitFor(() => expect(onAdded).toHaveBeenCalledWith('0x00124b0002'));
});

it('asks which installation, and tells equal base topics apart by their MQTT server', async () => {
  vi.mocked(listBridges).mockResolvedValue([bridge, { ...bridge, id: 2, mqttServerId: 4 }]);
  vi.mocked(listMqttServers).mockResolvedValue([
    { id: 3, name: 'Workshop broker' },
    { id: 4, name: 'Upstairs broker' },
  ]);
  show();
  expect(await screen.findByRole('heading', { name: 'Which installation?' })).toBeTruthy();
  expect(await screen.findByText('Workshop broker')).toBeTruthy();
  expect(screen.getByText('Upstairs broker')).toBeTruthy();
  expect(screen.getByRole('listbox', { name: 'Which installation?' })).toBeTruthy();
});

it('shows a refusal in the language of the page', async () => {
  vi.mocked(getPairing).mockResolvedValue(open([joined({})]));
  vi.mocked(renameDevice).mockRejectedValue(
    new PluginApiError('it is empty', 400, { en: 'it is empty', de: 'er ist leer' }),
  );
  useTranslationState.getState().setLanguage('de');
  try {
    show();
    await press('Kopplung starten');
    await press('Speichern und öffnen');
    expect(await screen.findByText('er ist leer')).toBeTruthy();
  } finally {
    useTranslationState.getState().setLanguage('en');
  }
});
