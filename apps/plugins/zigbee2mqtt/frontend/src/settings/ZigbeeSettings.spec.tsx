// @vitest-environment jsdom
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { cleanup, configure, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import {
  discover,
  getSettings,
  listBridges,
  listHostDevices,
  listMqttReplacements,
  listMqttServers,
  updateBridge,
  type Bridge,
} from '../api';
import { ZigbeeSettings } from './ZigbeeSettings';

vi.mock('../api', async (original) => ({
  ...(await original<typeof import('../api')>()),
  discover: vi.fn(),
  getSettings: vi.fn(),
  listBridges: vi.fn(),
  listHostDevices: vi.fn(),
  listMqttReplacements: vi.fn(),
  listMqttServers: vi.fn(),
  updateBridge: vi.fn(),
}));

const bridge: Bridge = {
  id: 1,
  name: 'Workshop',
  mqttServerId: 2,
  mqttServerName: 'Broker',
  baseTopic: 'zigbee2mqtt',
  status: 'online',
  version: '2.14.4',
  coordinator: 'ZStack3x0',
  deviceCount: 14,
  groupCount: 2,
  deviceIds: [],
  pairingOpen: false,
};

// Several plugins are checked at once, so a page can take longer than the default second.
configure({ asyncUtilTimeout: 5000 });
beforeEach(() => {
  vi.resetAllMocks();
  vi.mocked(listMqttServers).mockResolvedValue([{ id: 2, name: 'Broker' }]);
  vi.mocked(getSettings).mockResolvedValue({ pictures: true });
  vi.mocked(listMqttReplacements).mockResolvedValue([]);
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
    { ...bridge, id: 3, name: null, baseTopic: 'attic', status: 'offline', mqttServerId: 9, mqttServerName: null },
  ]);
  show();
  expect(
    await screen.findByText(/Zigbee2MQTT 2.14.4 · 14 devices, 2 groups · pairing closed · Adapter: ZStack3x0/),
  ).toBeTruthy();
  expect(screen.getByText('Zigbee2MQTT is offline')).toBeTruthy();
  expect(await screen.findByText('Broker · zigbee2mqtt')).toBeTruthy();
  expect(screen.getByText('#9 · attic')).toBeTruthy();
});

const flow = { id: 7, name: 'Fan', enabled: true, stopped: false, resourceId: 5, resourceName: 'Laser' };
const edit = async () => {
  fireEvent.click(await screen.findByRole('button', { name: /Workshop/ }));
  fireEvent.click(await screen.findByRole('menuitem', { name: 'Edit' }));
};

it('saves a new name of a connection right away', async () => {
  vi.mocked(listBridges).mockResolvedValue([bridge]);
  vi.mocked(updateBridge).mockResolvedValue(bridge);
  show();
  await edit();
  expect(screen.getByText('MQTT server')).toBeTruthy();
  expect(screen.getByRole('listbox', { name: 'MQTT server' })).toBeTruthy();
  fireEvent.change(await screen.findByLabelText(/^Name/), { target: { value: 'Attic' } });
  fireEvent.click(screen.getByRole('button', { name: 'Save' }));
  await waitFor(() =>
    expect(updateBridge).toHaveBeenCalledWith(1, { mqttServerId: 2, baseTopic: 'zigbee2mqtt', name: 'Attic' }),
  );
});

it('asks before a connection goes to another place, and names the flows that lose their devices', async () => {
  vi.mocked(listBridges).mockResolvedValue([{ ...bridge, deviceIds: ['0x1'] }]);
  vi.mocked(listHostDevices).mockResolvedValue([{ provider: 'zigbee2mqtt', id: '0x1', name: 'Plug', flows: [flow] }]);
  vi.mocked(updateBridge).mockResolvedValue(bridge);
  show();
  await edit();
  fireEvent.change(await screen.findByLabelText(/Base topic/), { target: { value: 'house/zigbee' } });
  fireEvent.click(screen.getByRole('button', { name: 'Save' }));
  const dialog = await screen.findByRole('alertdialog', { name: 'Change the connection?' });
  expect(await within(dialog).findByRole('link', { name: 'Fan (Laser)' })).toBeTruthy();
  expect(updateBridge).not.toHaveBeenCalled();
  fireEvent.click(within(dialog).getByRole('button', { name: 'Save' }));
  await waitFor(() =>
    expect(updateBridge).toHaveBeenCalledWith(1, { mqttServerId: 2, baseTopic: 'house/zigbee', name: 'Workshop' }),
  );
});

it('says that no other Zigbee2MQTT was found when one is connected already', async () => {
  vi.mocked(listBridges).mockResolvedValue([bridge]);
  vi.mocked(discover).mockResolvedValue({ found: [], unreachable: [] });
  show();
  fireEvent.click(await screen.findByRole('button', { name: 'Add another' }));
  expect(await screen.findByText('No other Zigbee2MQTT was found.')).toBeTruthy();
});

it('keeps the list when asking again fails', async () => {
  vi.mocked(listBridges).mockResolvedValueOnce([bridge]).mockRejectedValue(new Error('Attraccess is away'));
  show();
  expect(await screen.findByText('Attraccess is away', undefined, { timeout: 8000 })).toBeTruthy();
  expect(screen.getByText('Workshop')).toBeTruthy();
});

it('names the connection to disconnect and links to the flows that use its devices', async () => {
  vi.mocked(listBridges).mockResolvedValue([{ ...bridge, name: null, deviceIds: ['0x1'] }]);
  vi.mocked(listHostDevices).mockResolvedValue([{ provider: 'zigbee2mqtt', id: '0x1', name: 'Plug', flows: [flow] }]);
  show();
  await screen.findByText('Broker · zigbee2mqtt');
  fireEvent.click(await screen.findByRole('button', { name: /zigbee2mqtt/ }));
  fireEvent.click(await screen.findByRole('menuitem', { name: 'Disconnect' }));
  expect(await screen.findByRole('alertdialog', { name: 'Disconnect Broker · zigbee2mqtt?' })).toBeTruthy();
  const link = await screen.findByRole('link', { name: 'Fan (Laser)' });
  expect(link.getAttribute('href')).toBe('/resources/5/flows/7');
});

it('points to the MQTT devices that are probably Zigbee devices and still undecided', async () => {
  vi.mocked(listBridges).mockResolvedValue([bridge]);
  vi.mocked(listMqttReplacements).mockResolvedValue([
    { keptBoth: false, target: { provider: 'zigbee2mqtt' } },
    { keptBoth: true, target: { provider: 'zigbee2mqtt' } },
  ]);
  show();
  expect(await screen.findByText('1 MQTT device looks like a Zigbee device you have now')).toBeTruthy();
  expect(screen.getByRole('link', { name: 'Review' }).getAttribute('href')).toBe('/devices/duplicates');
});
