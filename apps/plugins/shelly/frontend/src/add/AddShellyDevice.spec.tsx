// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter, Route, Routes, useLocation } from 'react-router-dom';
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

function Where() {
  const location = useLocation();
  return <output data-testid="location">{location.pathname + location.search}</output>;
}

/** The add page inside the host's router; anything else it navigates to shows only the location. */
function renderAdd(onAdded = vi.fn(), onCancel = vi.fn()) {
  return render(
    <MemoryRouter initialEntries={['/devices/new/shelly']}>
      <Where />
      <Routes>
        <Route path="/devices/new/shelly" element={<AddShellyDevice onAdded={onAdded} onCancel={onCancel} />} />
        <Route path="*" element={null} />
      </Routes>
    </MemoryRouter>,
  );
}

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
  renderAdd(onAdded);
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
  renderAdd(onAdded);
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
  renderAdd(onAdded);
  await screen.findByText('Found light');
  fireEvent.click(screen.getByRole('button', { name: 'Set up a new Shelly over Bluetooth' }));
  fireEvent.click(screen.getByRole('button', { name: 'bluetooth panel' }));
  expect(onAdded).toHaveBeenCalledExactlyOnceWith('BLE-1');
  fireEvent.click(screen.getByRole('button', { name: 'Back' }));
  expect(await screen.findByText('Other ways to add a Shelly')).toBeTruthy();
});

it('leaves for the Shellys in the device list with "Done" after a search, not back to the picker', async () => {
  const onCancel = vi.fn();
  renderAdd(vi.fn(), onCancel);
  await screen.findByText('Found light');
  fireEvent.click(screen.getByRole('button', { name: 'Done' }));
  await waitFor(() => expect(screen.getByTestId('location').textContent).toBe('/devices?provider=shelly'));
  expect(onCancel).not.toHaveBeenCalled();
});

/** Submits the form of a field as Enter does; false when the browser would not reload the page. */
const pressEnter = (field: HTMLElement) => fireEvent.submit(field.closest('form') as HTMLFormElement);

it('searches the typed subnet on Enter without reloading the page, once while the search runs', async () => {
  renderAdd();
  await screen.findByText('Found light');
  const subnet = screen.getByLabelText(/^Subnet to scan/) as HTMLInputElement;
  fireEvent.change(subnet, { target: { value: '192.0.2.0/24' } });
  vi.mocked(discoverDevices).mockReturnValue(new Promise(() => undefined));
  expect(pressEnter(subnet)).toBe(false);
  expect(pressEnter(subnet)).toBe(false);
  expect(discoverDevices).toHaveBeenCalledTimes(2);
  expect(discoverDevices).toHaveBeenLastCalledWith({ cidr: '192.0.2.0/24' });
  expect(subnet.value).toBe('192.0.2.0/24');
});

it('adds the typed address on Enter without reloading the page, and asks for one that is only spaces', async () => {
  renderAdd();
  await screen.findByText('Found light');
  fireEvent.click(screen.getByRole('button', { name: 'Enter an address' }));
  const address = screen.getByLabelText('IP address') as HTMLInputElement;
  fireEvent.change(address, { target: { value: '   ' } });
  expect(pressEnter(address)).toBe(false);
  expect(document.querySelector('[data-cy="shelly-add-error"]')).not.toBeNull();
  expect(addDevice).not.toHaveBeenCalled();

  vi.mocked(addDevice).mockReturnValue(new Promise(() => undefined));
  fireEvent.change(address, { target: { value: '192.0.2.9' } });
  expect(pressEnter(address)).toBe(false);
  expect(pressEnter(address)).toBe(false);
  expect(addDevice).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ ipAddress: '192.0.2.9' }));
  expect(address.value).toBe('192.0.2.9');
});
