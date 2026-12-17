// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { addDevice, discoverDevices, listDevices, type ShellyDevice } from '../api';
import { AddShellyDevice } from './AddShellyDevice';

vi.mock('../api', async (original) => ({
  ...(await original<typeof import('../api')>()),
  addDevice: vi.fn(),
  discoverDevices: vi.fn(),
  listDevices: vi.fn(),
}));
vi.mock('../devices/bluetooth/BluetoothSetupPanel', () => ({
  BluetoothSetupPanel: ({ onAdded }: { onAdded: (id: string) => void }) => (
    <button onClick={() => onAdded('BLE-1')}>bluetooth panel</button>
  ),
}));

const known = { id: 7, hardwareId: 'A0B1C2D3E4F5' } as ShellyDevice;

beforeEach(() => {
  vi.resetAllMocks();
  vi.mocked(listDevices).mockResolvedValue([known]);
  vi.mocked(discoverDevices).mockResolvedValue({
    subnets: [],
    probed: 1,
    devices: [
      {
        deviceId: 7,
        ipAddress: '192.0.2.7',
        name: 'Found light',
        generation: 2,
        model: null,
        authState: 'none',
        isNew: true,
        source: 'mdns',
      },
    ],
  } as never);
});
afterEach(cleanup);

it('shows the Shellys found on the network first, then the other ways', async () => {
  const onAdded = vi.fn();
  render(<AddShellyDevice onAdded={onAdded} onCancel={vi.fn()} />);
  expect(await screen.findByText('Found light')).toBeTruthy();
  expect(discoverDevices).toHaveBeenCalledExactlyOnceWith({ cidr: undefined });
  const headings = screen.getAllByRole('heading', { level: 2 }).map((heading) => heading.textContent);
  expect(headings).toEqual(['Shellys on your network', 'Other ways to add a Shelly']);
  expect(screen.getByRole('button', { name: 'Enter an address' })).toBeTruthy();
  expect(screen.getByRole('button', { name: 'Set up a new Shelly over Bluetooth' })).toBeTruthy();
  fireEvent.click(await screen.findByRole('button', { name: 'Open' }));
  expect(onAdded).toHaveBeenCalledExactlyOnceWith('A0B1C2D3E4F5');
});

it('opens the address form inline, passes the new device on and goes back to the start', async () => {
  vi.mocked(addDevice).mockResolvedValue({ hardwareId: 'A0B1C2D3E4F5' } as ShellyDevice);
  const onAdded = vi.fn();
  render(<AddShellyDevice onAdded={onAdded} onCancel={vi.fn()} />);
  await screen.findByText('Found light');
  fireEvent.click(screen.getByRole('button', { name: 'Enter an address' }));
  expect(screen.queryByText('Found light')).toBeNull();
  fireEvent.click(screen.getByRole('button', { name: 'Back' }));
  expect(await screen.findByText('Shellys on your network')).toBeTruthy();
  fireEvent.click(screen.getByRole('button', { name: 'Enter an address' }));
  fireEvent.change(screen.getByLabelText('IP address'), { target: { value: '192.0.2.9' } });
  fireEvent.click(screen.getByRole('button', { name: 'Add device' }));
  await waitFor(() => expect(onAdded).toHaveBeenCalledExactlyOnceWith('A0B1C2D3E4F5'));
});

it('opens the Bluetooth setup inline and passes the new device on', async () => {
  const onAdded = vi.fn();
  render(<AddShellyDevice onAdded={onAdded} onCancel={vi.fn()} />);
  await screen.findByText('Found light');
  fireEvent.click(screen.getByRole('button', { name: 'Set up a new Shelly over Bluetooth' }));
  fireEvent.click(screen.getByRole('button', { name: 'bluetooth panel' }));
  expect(onAdded).toHaveBeenCalledExactlyOnceWith('BLE-1');
  fireEvent.click(screen.getByRole('button', { name: 'Back' }));
  expect(await screen.findByText('Other ways to add a Shelly')).toBeTruthy();
});
