// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { AddDeviceDrawer } from './devices/AddDeviceDrawer';
import { AdminPasswordDrawer } from './AdminPasswordDrawer';
import { DiscoverDrawer } from './DiscoverDrawer';
import { DeviceInfoDrawer } from './devices/info/DeviceInfoDrawer';
import { StoreAdminPasswordDrawer } from './devices/StoreAdminPasswordDrawer';
import {
  addDevice,
  discoverDevices,
  getDeviceInfo,
  setAdminPassword,
  storeAdminPassword,
  type ShellyDevice,
} from './api';
vi.mock('./api', async (original) => ({
  ...(await original<typeof import('./api')>()),
  addDevice: vi.fn(),
  discoverDevices: vi.fn(),
  getDeviceInfo: vi.fn(),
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
  const saved = vi.fn(),
    close = vi.fn();
  render(<AddDeviceDrawer isOpen onOpenChange={close} onAdded={saved} />);
  fireEvent.change(screen.getByLabelText('IP address'), { target: { value: ' 192.0.2.7 ' } });
  fireEvent.change(screen.getByLabelText('Name (optional)'), { target: { value: ' Workshop light ' } });
  fireEvent.click(screen.getByRole('button', { name: 'Add device' }));
  expect(await screen.findByText('Registry unavailable')).toBeTruthy();
  expect(saved).not.toHaveBeenCalled();
  expect(addDevice).toHaveBeenCalledTimes(1);
  fireEvent.click(screen.getByRole('button', { name: 'Add device' }));
  await waitFor(() => expect(saved).toHaveBeenCalledOnce());
  expect(addDevice).toHaveBeenLastCalledWith({
    ipAddress: '192.0.2.7',
    name: 'Workshop light',
    adminPassword: undefined,
  });
  expect(close).toHaveBeenCalledWith(false);
});
it('sends an optional admin password with the add and keeps the form when the device rejects it', async () => {
  vi.mocked(addDevice)
    .mockRejectedValueOnce(new Error('The device rejected this admin password.'))
    .mockResolvedValueOnce(device);
  const saved = vi.fn();
  render(<AddDeviceDrawer isOpen onOpenChange={vi.fn()} onAdded={saved} />);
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
  render(<AddDeviceDrawer isOpen onOpenChange={vi.fn()} onAdded={saved} />);
  fireEvent.change(screen.getByLabelText('IP address'), { target: { value: '192.0.2.7' } });
  fireEvent.change(screen.getByLabelText('Admin password (optional)'), { target: { value: '   ' } });
  fireEvent.click(screen.getByRole('button', { name: 'Add device' }));
  await waitFor(() => expect(saved).toHaveBeenCalledOnce());
  expect(addDevice).toHaveBeenLastCalledWith({ ipAddress: '192.0.2.7', name: undefined, adminPassword: undefined });
});
it('opens the add drawer empty again after it was cancelled, typed admin password included', async () => {
  const { rerender } = render(<AddDeviceDrawer isOpen onOpenChange={vi.fn()} onAdded={vi.fn()} />);
  fireEvent.change(screen.getByLabelText('IP address'), { target: { value: '192.0.2.7' } });
  fireEvent.change(screen.getByLabelText('Admin password (optional)'), { target: { value: 'typed-secret' } });
  rerender(<AddDeviceDrawer isOpen={false} onOpenChange={vi.fn()} onAdded={vi.fn()} />);
  rerender(<AddDeviceDrawer isOpen onOpenChange={vi.fn()} onAdded={vi.fn()} />);
  expect((screen.getByLabelText('IP address') as HTMLInputElement).value).toBe('');
  expect((screen.getByLabelText('Admin password (optional)') as HTMLInputElement).value).toBe('');
});
it('asks only for the new admin password; the server uses the stored one', async () => {
  vi.mocked(setAdminPassword).mockResolvedValue(device);
  const saved = vi.fn(),
    close = vi.fn();
  render(<AdminPasswordDrawer device={device} onOpenChange={close} onSaved={saved} />);
  expect(screen.queryByLabelText('Current password')).toBeNull();
  fireEvent.click(screen.getByRole('button', { name: 'Save password' }));
  expect(await screen.findByText('New password is required.')).toBeTruthy();
  fireEvent.change(screen.getByLabelText('New admin password'), { target: { value: ' new password ' } });
  fireEvent.click(screen.getByRole('button', { name: 'Save password' }));
  await waitFor(() => expect(saved).toHaveBeenCalledOnce());
  expect(setAdminPassword).toHaveBeenCalledWith(7, { password: 'new password' });
  expect(close).toHaveBeenCalledWith(false);
});
it('stores the admin password of a locked device and reports a rejection', async () => {
  vi.mocked(storeAdminPassword)
    .mockRejectedValueOnce(new Error('The device rejected this admin password.'))
    .mockResolvedValueOnce({ ...device, adminPasswordState: 'stored' });
  const stored = vi.fn(),
    close = vi.fn();
  render(
    <StoreAdminPasswordDrawer
      device={{ ...device, adminPasswordState: 'rejected' }}
      onOpenChange={close}
      onStored={stored}
    />,
  );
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
  expect(close).toHaveBeenCalledWith(false);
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
  const saved = vi.fn();
  render(<DiscoverDrawer isOpen onOpenChange={vi.fn()} onDiscovered={saved} />);
  fireEvent.change(screen.getByPlaceholderText('192.168.1.0/24'), { target: { value: ' 192.0.2.0/24 ' } });
  fireEvent.click(screen.getByRole('button', { name: /Start discovery/ }));
  expect(await screen.findByText('Found 2, added 1')).toBeTruthy();
  expect(screen.getByText('Already known')).toBeTruthy();
  expect(discoverDevices).toHaveBeenCalledExactlyOnceWith({ cidr: '192.0.2.0/24' });
  expect(saved).toHaveBeenCalledOnce();
});
it('reports discovery failures and supports an mDNS-only retry with no results', async () => {
  vi.mocked(discoverDevices)
    .mockRejectedValueOnce(new Error('Invalid subnet'))
    .mockResolvedValueOnce({ subnets: [], probed: 1, devices: [] });
  render(<DiscoverDrawer isOpen onOpenChange={vi.fn()} onDiscovered={vi.fn()} />);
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
  render(<DeviceInfoDrawer device={device} onOpenChange={vi.fn()} onFailed={failed} />);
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
  render(<DeviceInfoDrawer device={{ ...device, authState: 'none' }} onOpenChange={vi.fn()} onFailed={vi.fn()} />);
  await waitFor(() => expect(getDeviceInfo).toHaveBeenCalledWith(7));
  expect(await screen.findByText('Gen 1')).toBeTruthy();
});
