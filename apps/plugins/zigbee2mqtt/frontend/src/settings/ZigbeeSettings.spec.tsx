// @vitest-environment jsdom
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { getSettings, listBridges, listHostDevices, listMqttServers, updateBridge, type Bridge } from '../api';
import { ZigbeeSettings } from './ZigbeeSettings';

vi.mock('../api', async (original) => ({
  ...(await original<typeof import('../api')>()),
  getSettings: vi.fn(),
  listBridges: vi.fn(),
  listHostDevices: vi.fn(),
  listMqttServers: vi.fn(),
  updateBridge: vi.fn(),
}));

const bridge: Bridge = {
  id: 1,
  name: 'Workshop',
  mqttServerId: 2,
  baseTopic: 'zigbee2mqtt',
  status: 'online',
  version: '2.14.4',
  coordinator: 'ZStack3x0',
  deviceCount: 14,
  groupCount: 2,
  deviceIds: [],
  pairingOpen: false,
};

beforeEach(() => {
  vi.resetAllMocks();
  vi.mocked(listMqttServers).mockResolvedValue([{ id: 2, name: 'Broker' }]);
  vi.mocked(getSettings).mockResolvedValue({ pictures: true });
});
afterEach(cleanup);

const show = () =>
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <MemoryRouter>
        <ZigbeeSettings />
      </MemoryRouter>
    </QueryClientProvider>,
  );

it('lists the connections with how they are', async () => {
  vi.mocked(listBridges).mockResolvedValue([
    bridge,
    { ...bridge, id: 3, name: null, baseTopic: 'attic', status: 'offline', mqttServerId: 9 },
  ]);
  show();
  expect(await screen.findByText(/Zigbee2MQTT 2.14.4 · 14 devices, 2 groups · pairing closed/)).toBeTruthy();
  expect(screen.getByText('Zigbee2MQTT is offline')).toBeTruthy();
  expect(await screen.findByText('Broker · zigbee2mqtt')).toBeTruthy();
  expect(screen.getByText('#9 · attic')).toBeTruthy();
});

it('saves an edited connection', async () => {
  vi.mocked(listBridges).mockResolvedValue([bridge]);
  vi.mocked(updateBridge).mockResolvedValue(bridge);
  show();
  fireEvent.click(await screen.findByRole('button', { name: /Workshop/ }));
  fireEvent.click(await screen.findByRole('menuitem', { name: 'Edit' }));
  expect(screen.getByText('MQTT server')).toBeTruthy();
  expect(screen.getByRole('listbox', { name: 'MQTT server' })).toBeTruthy();
  fireEvent.change(await screen.findByLabelText(/Base topic/), { target: { value: 'house/zigbee' } });
  fireEvent.click(screen.getByRole('button', { name: 'Save' }));
  await waitFor(() =>
    expect(updateBridge).toHaveBeenCalledWith(1, { mqttServerId: 2, baseTopic: 'house/zigbee', name: 'Workshop' }),
  );
});

it('names the connection to disconnect and links to the flows that use its devices', async () => {
  vi.mocked(listBridges).mockResolvedValue([{ ...bridge, name: null, deviceIds: ['0x1'] }]);
  const flow = { id: 7, name: 'Fan', enabled: true, stopped: false, resourceId: 5, resourceName: 'Laser' };
  vi.mocked(listHostDevices).mockResolvedValue([{ provider: 'zigbee2mqtt', id: '0x1', name: 'Plug', flows: [flow] }]);
  show();
  await screen.findByText('Broker · zigbee2mqtt');
  fireEvent.click(await screen.findByRole('button', { name: /zigbee2mqtt/ }));
  fireEvent.click(await screen.findByRole('menuitem', { name: 'Disconnect' }));
  expect(await screen.findByRole('alertdialog', { name: 'Disconnect Broker · zigbee2mqtt?' })).toBeTruthy();
  const link = await screen.findByRole('link', { name: 'Fan (Laser)' });
  expect(link.getAttribute('href')).toBe('/resources/5/flows/7');
});
