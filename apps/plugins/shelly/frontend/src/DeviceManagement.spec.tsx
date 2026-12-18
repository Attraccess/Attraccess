// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { AddByIpForm } from './add/AddByIpForm';
import { AdminPasswordForm } from './device/AdminPasswordForm';
import { DiscoverPanel } from './add/DiscoverPanel';
import { DiagnosticsPanel } from './devices/info/DiagnosticsPanel';
import { StoreAdminPasswordForm } from './device/StoreAdminPasswordForm';
import {
  addDevice,
  discoverDevices,
  getDeviceInfo,
  listDevices,
  setAdminPassword,
  storeAdminPassword,
  type ShellyDevice,
} from './api';
vi.mock('./api', async (original) => ({
  ...(await original<typeof import('./api')>()),
  addDevice: vi.fn(),
  discoverDevices: vi.fn(),
  getDeviceInfo: vi.fn(),
  listDevices: vi.fn(),
  setAdminPassword: vi.fn(),
  storeAdminPassword: vi.fn(),
}));
const device: ShellyDevice = {
  hardwareId: 'A0B1C2D3E4F5',
  id: 7,
  name: 'Workshop light',
  ipAddress: '192.0.2.7',
  generation: 2,
  model: 'Plus1',
  authState: 'required',
  adminPasswordState: 'stored',
  lastProbeAt: null,
  lastProbeError: null,
  createdAt: '2026-09-22',
  updatedAt: '2026-09-22',
};
beforeEach(() => {
  vi.resetAllMocks();
});
afterEach(cleanup);
it('adds a trimmed address once and preserves failed input for retry', async () => {
  vi.mocked(addDevice).mockRejectedValueOnce(new Error('Registry unavailable')).mockResolvedValueOnce(device);
  const saved = vi.fn();
  render(<AddByIpForm onAdded={saved} onCancel={vi.fn()} onDone={vi.fn()} />);
  fireEvent.change(screen.getByLabelText('IP address'), { target: { value: ' 192.0.2.7 ' } });
  fireEvent.change(screen.getByLabelText('Name (optional)'), { target: { value: ' Workshop light ' } });
  fireEvent.click(screen.getByRole('button', { name: 'Add device' }));
  expect(await screen.findByText('Registry unavailable')).toBeTruthy();
  expect(saved).not.toHaveBeenCalled();
  expect(addDevice).toHaveBeenCalledTimes(1);
  fireEvent.click(screen.getByRole('button', { name: 'Add device' }));
  await waitFor(() => expect(saved).toHaveBeenCalledOnce());
  // The host opens the page of the new device, which it names by its hardware ID.
  expect(saved).toHaveBeenCalledWith('A0B1C2D3E4F5');
  expect(addDevice).toHaveBeenLastCalledWith({
    ipAddress: '192.0.2.7',
    name: 'Workshop light',
    adminPassword: undefined,
  });
});
it('sends an optional admin password with the add and keeps the form when the device rejects it', async () => {
  vi.mocked(addDevice)
    .mockRejectedValueOnce(new Error('The device rejected this admin password.'))
    .mockResolvedValueOnce(device);
  const saved = vi.fn();
  render(<AddByIpForm onAdded={saved} onCancel={vi.fn()} onDone={vi.fn()} />);
  fireEvent.change(screen.getByLabelText('IP address'), { target: { value: '192.0.2.7' } });
  fireEvent.change(screen.getByLabelText('Admin password (optional)'), { target: { value: 'wrong' } });
  fireEvent.click(screen.getByRole('button', { name: 'Add device' }));
  expect(await screen.findByText('The device rejected this admin password.')).toBeTruthy();
  expect(saved).not.toHaveBeenCalled();
  expect(addDevice).toHaveBeenLastCalledWith({ ipAddress: '192.0.2.7', name: undefined, adminPassword: 'wrong' });
  // An existing password is sent exactly as typed, surrounding spaces included.
  fireEvent.change(screen.getByLabelText('Admin password (optional)'), { target: { value: ' right ' } });
  fireEvent.click(screen.getByRole('button', { name: 'Add device' }));
  await waitFor(() => expect(saved).toHaveBeenCalledOnce());
  expect(addDevice).toHaveBeenLastCalledWith({ ipAddress: '192.0.2.7', name: undefined, adminPassword: ' right ' });
});
it('treats an admin password of only spaces as none', async () => {
  vi.mocked(addDevice).mockResolvedValue(device);
  const saved = vi.fn();
  render(<AddByIpForm onAdded={saved} onCancel={vi.fn()} onDone={vi.fn()} />);
  fireEvent.change(screen.getByLabelText('IP address'), { target: { value: '192.0.2.7' } });
  fireEvent.change(screen.getByLabelText('Admin password (optional)'), { target: { value: '   ' } });
  fireEvent.click(screen.getByRole('button', { name: 'Add device' }));
  await waitFor(() => expect(saved).toHaveBeenCalledOnce());
  expect(addDevice).toHaveBeenLastCalledWith({ ipAddress: '192.0.2.7', name: undefined, adminPassword: undefined });
});
it('does not open a device that has not told its hardware ID, and says so', async () => {
  vi.mocked(addDevice).mockResolvedValue({ ...device, hardwareId: null });
  const saved = vi.fn();
  const cancel = vi.fn();
  const done = vi.fn();
  render(<AddByIpForm onAdded={saved} onCancel={cancel} onDone={done} />);
  fireEvent.change(screen.getByLabelText('IP address'), { target: { value: '192.0.2.7' } });
  fireEvent.click(screen.getByRole('button', { name: 'Add device' }));
  expect(await screen.findByText('Device added, not answering yet')).toBeTruthy();
  expect(saved).not.toHaveBeenCalled();
  // The device was added: "Done" leaves for the device list, it does not cancel.
  fireEvent.click(screen.getByRole('button', { name: 'Done' }));
  expect(done).toHaveBeenCalledOnce();
  expect(cancel).not.toHaveBeenCalled();
});
it('asks only for the new admin password; the server uses the stored one', async () => {
  vi.mocked(setAdminPassword).mockResolvedValue(device);
  const saved = vi.fn();
  render(<AdminPasswordForm device={device} onSaved={saved} />);
  expect(screen.queryByLabelText('Current password')).toBeNull();
  fireEvent.click(screen.getByRole('button', { name: 'Save password' }));
  expect(await screen.findByText('New password is required.')).toBeTruthy();
  fireEvent.change(screen.getByLabelText('New admin password'), { target: { value: ' new password ' } });
  fireEvent.click(screen.getByRole('button', { name: 'Save password' }));
  await waitFor(() => expect(saved).toHaveBeenCalledOnce());
  expect(setAdminPassword).toHaveBeenCalledWith(7, { password: 'new password' });
});
it('stores the admin password of a locked device and reports a rejection', async () => {
  vi.mocked(storeAdminPassword)
    .mockRejectedValueOnce(new Error('The device rejected this admin password.'))
    .mockResolvedValueOnce({ ...device, adminPasswordState: 'stored' });
  const stored = vi.fn();
  render(<StoreAdminPasswordForm device={{ ...device, adminPasswordState: 'rejected' }} onStored={stored} />);
  expect(screen.getByText(/no longer accepts the stored password/)).toBeTruthy();
  fireEvent.click(screen.getByRole('button', { name: /Check and store/ }));
  expect(await screen.findByText('Password is required.')).toBeTruthy();
  expect(storeAdminPassword).not.toHaveBeenCalled();
  fireEvent.change(screen.getByLabelText('Admin password'), { target: { value: 'wrong' } });
  fireEvent.click(screen.getByRole('button', { name: /Check and store/ }));
  expect(await screen.findByText('The device rejected this admin password.')).toBeTruthy();
  expect(stored).not.toHaveBeenCalled();
  fireEvent.change(screen.getByLabelText('Admin password'), { target: { value: ' right ' } });
  fireEvent.click(screen.getByRole('button', { name: /Check and store/ }));
  await waitFor(() => expect(stored).toHaveBeenCalledOnce());
  expect(storeAdminPassword).toHaveBeenLastCalledWith(7, ' right ');
});
it('discovers devices once per submission and distinguishes new from known devices', async () => {
  vi.mocked(discoverDevices).mockResolvedValue({
    subnets: ['192.0.2.0/24'],
    probed: 254,
    devices: [
      {
        deviceId: 7,
        ipAddress: device.ipAddress,
        name: device.name,
        generation: 2,
        model: 'Plus1',
        authState: 'required',
        isNew: true,
        source: 'scan',
      },
      {
        deviceId: 8,
        ipAddress: '192.0.2.8',
        name: 'Known light',
        generation: 1,
        model: null,
        authState: 'none',
        isNew: false,
        source: 'mdns',
      },
    ],
  });
  vi.mocked(listDevices).mockResolvedValue([device]);
  const open = vi.fn();
  const cancel = vi.fn();
  const done = vi.fn();
  render(<DiscoverPanel onOpen={open} onCancel={cancel} onDone={done} />);
  // Before a search, the button cancels.
  fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));
  expect(cancel).toHaveBeenCalledOnce();
  fireEvent.change(screen.getByPlaceholderText('192.168.1.0/24'), { target: { value: ' 192.0.2.0/24 ' } });
  fireEvent.click(screen.getByRole('button', { name: /Start discovery/ }));
  expect(await screen.findByText('Found 2, added 1')).toBeTruthy();
  expect(screen.getByText('Already known')).toBeTruthy();
  expect(discoverDevices).toHaveBeenCalledExactlyOnceWith({ cidr: '192.0.2.0/24' });
  // A device that told its hardware ID can be opened on its own page.
  fireEvent.click(await screen.findByRole('button', { name: 'Open' }));
  expect(open).toHaveBeenCalledExactlyOnceWith('A0B1C2D3E4F5');
  // After a search, which may have added devices, it is "Done" and leaves for the device list.
  fireEvent.click(screen.getByRole('button', { name: 'Done' }));
  expect(done).toHaveBeenCalledOnce();
  expect(cancel).toHaveBeenCalledOnce();
});
it('reports discovery failures and supports an mDNS-only retry with no results', async () => {
  vi.mocked(discoverDevices)
    .mockRejectedValueOnce(new Error('Invalid subnet'))
    .mockResolvedValueOnce({ subnets: [], probed: 1, devices: [] });
  render(<DiscoverPanel onOpen={vi.fn()} onCancel={vi.fn()} onDone={vi.fn()} />);
  fireEvent.click(screen.getByRole('button', { name: /Start discovery/ }));
  expect(await screen.findByText('Invalid subnet')).toBeTruthy();
  fireEvent.click(screen.getByRole('button', { name: /Start discovery/ }));
  expect(await screen.findByText('No devices found')).toBeTruthy();
  expect(discoverDevices).toHaveBeenLastCalledWith({ cidr: undefined });
});
it('loads a protected device with the stored password, without a password form, and refreshes', async () => {
  vi.mocked(getDeviceInfo)
    .mockRejectedValueOnce(new Error('The device rejected the stored admin password.'))
    .mockResolvedValue({
      generation: 2,
      status: { sys: { uptime: 3660 }, wifi: { ssid: 'Workshop WiFi', rssi: -50 } },
      config: { sys: { device: { name: 'Workshop light' } } },
      fetchedAt: '2026-09-22T10:00:00Z',
    });
  const failed = vi.fn();
  render(<DiagnosticsPanel device={device} onFailed={failed} />);
  expect(await screen.findByText('The device rejected the stored admin password.')).toBeTruthy();
  expect(failed).toHaveBeenCalledOnce();
  expect(screen.queryByLabelText('Admin password')).toBeNull();
  fireEvent.click(screen.getByRole('button', { name: 'Refresh' }));
  expect(await screen.findByText('Workshop WiFi')).toBeTruthy();
  expect(screen.getByText('1h 1m')).toBeTruthy();
  expect(getDeviceInfo).toHaveBeenLastCalledWith(7);
});
it('automatically loads unprotected device details', async () => {
  vi.mocked(getDeviceInfo).mockResolvedValue({
    generation: 1,
    status: {},
    config: {},
    fetchedAt: '2026-09-22T10:00:00Z',
  });
  render(<DiagnosticsPanel device={{ ...device, authState: 'none' }} onFailed={vi.fn()} />);
  await waitFor(() => expect(getDeviceInfo).toHaveBeenCalledWith(7));
  expect(await screen.findByText('Gen 1')).toBeTruthy();
});
