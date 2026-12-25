// @vitest-environment jsdom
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
  ...patch,
});
const open = (devices: PairingDevice[]): Pairing => ({ open: true, remainingSeconds: 221, devices });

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
  vi.mocked(getPairing).mockResolvedValue({ open: false, remainingSeconds: 0, devices: [] });
  show();
  await press('Start pairing');
  expect(await screen.findByText('No device joined in time.')).toBeTruthy();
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
