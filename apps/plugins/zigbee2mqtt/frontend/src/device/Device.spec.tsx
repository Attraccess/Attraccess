// @vitest-environment jsdom
import { useTranslationState } from '@attraccess/plugins-frontend-ui';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { cleanup, configure, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import type { ReactNode } from 'react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import {
  abortFirmware,
  checkFirmware,
  forceRemoveDevice,
  getDevice,
  getFirmware,
  installFirmware,
  type Firmware,
} from '../api';
import { FirmwareTab } from './FirmwareTab';
import { ZigbeeSection } from './ZigbeeSection';

const useDevicesGetFlows = vi.hoisted(() => vi.fn());
vi.mock('@attraccess/react-query-client', () => ({ useDevicesGetFlows }));
vi.mock('../api', async (original) => ({
  ...(await original<typeof import('../api')>()),
  abortFirmware: vi.fn(),
  checkFirmware: vi.fn(),
  forceRemoveDevice: vi.fn(),
  getDevice: vi.fn(),
  getFirmware: vi.fn(),
  installFirmware: vi.fn(),
}));

const firmware: Firmware = {
  supported: true,
  state: 'available',
  progress: null,
  remainingSeconds: null,
  installedVersion: '1',
  latestVersion: '2',
  error: null,
  updated: false,
  aborted: false,
  online: true,
};

const show = (node: ReactNode) =>
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <MemoryRouter initialEntries={['/device']}>
        <Routes>
          <Route path="/device" element={node} />
          <Route path="/devices" element={<p>The device list</p>} />
        </Routes>
      </MemoryRouter>
    </QueryClientProvider>,
  );

// Several plugins are checked at once, so a page can take longer than the default second.
configure({ asyncUtilTimeout: 5000 });
beforeEach(() => {
  vi.resetAllMocks();
  useDevicesGetFlows.mockReturnValue({ data: { flows: [] }, isError: false, isFetching: false });
});
afterEach(cleanup);

it('installs an update only after a confirmation that warns about the device switching off', async () => {
  vi.mocked(getFirmware).mockResolvedValue(firmware);
  vi.mocked(installFirmware).mockResolvedValue(null);
  show(<FirmwareTab deviceId="0x1" />);
  fireEvent.click(await screen.findByRole('button', { name: 'Install update' }));
  expect(await screen.findByText(/may switch off for a moment/)).toBeTruthy();
  expect(installFirmware).not.toHaveBeenCalled();
  const buttons = screen.getAllByRole('button', { name: /Install update|Confirm|Continue/ });
  fireEvent.click(buttons[buttons.length - 1]);
  await waitFor(() => expect(installFirmware).toHaveBeenCalledWith('0x1'));
});

it('shows how far a running update is and the error of a failed one', async () => {
  vi.mocked(getFirmware).mockResolvedValue({ ...firmware, state: 'updating', progress: 35, remainingSeconds: 360 });
  show(<FirmwareTab deviceId="0x1" />);
  expect(await screen.findByText('Installing: 35 %')).toBeTruthy();
  expect(screen.getByText('about 6 minutes left')).toBeTruthy();
  cleanup();
  vi.mocked(getFirmware).mockResolvedValue({ ...firmware, error: 'Device did not respond' });
  show(<FirmwareTab deviceId="0x1" />);
  expect(await screen.findByText('Device did not respond')).toBeTruthy();
});

it('checks for an update on request and can stop a running one', async () => {
  vi.mocked(getFirmware).mockResolvedValue({ ...firmware, state: 'idle', updated: true });
  vi.mocked(checkFirmware).mockResolvedValue({ available: false });
  show(<FirmwareTab deviceId="0x1" />);
  expect(await screen.findByText('Up to date')).toBeTruthy();
  expect(screen.getByText('The update was installed.')).toBeTruthy();
  fireEvent.click(screen.getByRole('button', { name: 'Check for updates' }));
  expect(await screen.findByText('No update is available.')).toBeTruthy();
  cleanup();
  vi.mocked(getFirmware).mockResolvedValue({ ...firmware, state: null, online: false });
  show(<FirmwareTab deviceId="0x1" />);
  fireEvent.click(await screen.findByRole('button', { name: 'Check for updates' }));
  await waitFor(() => expect(checkFirmware).toHaveBeenCalledTimes(2));
  expect(screen.queryByText('No update is available.')).toBeNull();
  cleanup();
  vi.mocked(getFirmware).mockResolvedValue({
    ...firmware,
    state: 'updating',
    installedVersion: null,
    latestVersion: null,
  });
  vi.mocked(abortFirmware).mockResolvedValue(null);
  show(<FirmwareTab deviceId="0x1" />);
  fireEvent.click(await screen.findByRole('button', { name: 'Stop the update' }));
  await waitFor(() => expect(abortFirmware).toHaveBeenCalledWith('0x1'));
  expect(screen.getAllByText('Unknown')).toHaveLength(2);
});

it('drops what did not work while Zigbee2MQTT was away once it is back', async () => {
  vi.mocked(getFirmware).mockResolvedValue({ ...firmware, state: null, online: false });
  vi.mocked(checkFirmware).mockRejectedValue(new Error('Zigbee2MQTT cannot be reached.'));
  show(<FirmwareTab deviceId="0x1" />);
  fireEvent.click(await screen.findByRole('button', { name: 'Check for updates' }));
  expect(await screen.findByText('Zigbee2MQTT cannot be reached.')).toBeTruthy();
  vi.mocked(getFirmware).mockResolvedValue(firmware);
  await waitFor(() => expect(screen.queryByText('Zigbee2MQTT cannot be reached.')).toBeNull(), { timeout: 8000 });
});

it('says so when a device has no firmware updates, or they cannot be read', async () => {
  vi.mocked(getFirmware).mockResolvedValue({ ...firmware, supported: false });
  show(<FirmwareTab deviceId="0x1" />);
  expect(await screen.findByText('This device has no firmware updates.')).toBeTruthy();
  cleanup();
  vi.mocked(getFirmware).mockRejectedValue(new Error('Zigbee2MQTT is away'));
  show(<FirmwareTab deviceId="0x1" />);
  expect(await screen.findByText('Zigbee2MQTT is away')).toBeTruthy();
});

it('forces a removal only after a confirmation that names the flows, and says that it is done', async () => {
  vi.mocked(getDevice).mockResolvedValue({
    ieeeAddress: '0x00124b0001',
    address: '0x00124b0001',
    name: 'Plug',
    manufacturer: 'Acme',
    model: 'Plug 1',
    powerSource: 'Mains (single phase)',
    lastHeard: null,
    linkQuality: 120,
  } as never);
  vi.mocked(forceRemoveDevice).mockResolvedValue(null);
  const flow = { id: 7, name: 'Fan', enabled: true, stopped: false, resourceId: 5, resourceName: 'Laser' };
  useDevicesGetFlows.mockReturnValue({ data: { flows: [flow] }, isError: false, isFetching: false });
  show(<ZigbeeSection deviceId="0x1" />);
  expect(await screen.findByText('120 / 255')).toBeTruthy();
  expect(screen.getByText('Mains (single phase)')).toBeTruthy();
  fireEvent.click(screen.getByRole('button', { name: 'Force removal' }));
  const dialog = await screen.findByRole('alertdialog', { name: 'Force removal?' });
  expect(within(dialog).getByText(/forgets the device without telling it/)).toBeTruthy();
  expect(within(dialog).getByRole('link', { name: 'Fan (Laser)' })).toBeTruthy();
  expect(useDevicesGetFlows.mock.calls[0][0]).toEqual({ path: { provider: 'zigbee2mqtt', deviceId: '0x1' } });
  expect(forceRemoveDevice).not.toHaveBeenCalled();
  fireEvent.click(within(dialog).getByRole('button', { name: 'Force removal' }));
  const done = await screen.findByRole('alertdialog', { name: 'Device removed' });
  expect(forceRemoveDevice).toHaveBeenCalledWith('0x1');
  fireEvent.click(within(done).getByRole('button', { name: 'Close' }));
  expect(await screen.findByText('The device list')).toBeTruthy();
});

it('names the power supply in the language of the page, and shows one it does not know as it comes', async () => {
  useTranslationState.getState().setLanguage('de');
  try {
    vi.mocked(getDevice).mockResolvedValue({ address: '0x1', powerSource: 'Battery', linkQuality: null } as never);
    show(<ZigbeeSection deviceId="0x1" />);
    expect(await screen.findByText('Batterie')).toBeTruthy();
    cleanup();
    vi.mocked(getDevice).mockResolvedValue({ address: '0x1', powerSource: 'Solar', linkQuality: null } as never);
    show(<ZigbeeSection deviceId="0x1" />);
    expect(await screen.findByText('Solar')).toBeTruthy();
  } finally {
    useTranslationState.getState().setLanguage('en');
  }
});

const installFrom = async () => {
  fireEvent.click(await screen.findByRole('button', { name: 'Install update' }));
  const dialog = await screen.findByRole('alertdialog');
  fireEvent.click(within(dialog).getByRole('button', { name: 'Install update' }));
  await waitFor(() => expect(installFirmware).toHaveBeenCalled());
};

it('does not send an update twice before it reports anything, but offers it again when nothing comes', async () => {
  vi.mocked(getFirmware).mockResolvedValue(firmware);
  vi.mocked(installFirmware).mockResolvedValue(null);
  show(<FirmwareTab deviceId="0x1" />);
  await installFrom();
  expect(await screen.findByText('The update is starting…', { selector: ':not([role])' })).toBeTruthy();
  await waitFor(() => expect(screen.queryByRole('alertdialog')).toBeNull());
  const install = screen.getByRole('button', { name: /Install update/ });
  fireEvent.click(install);
  expect(screen.queryByRole('alertdialog')).toBeNull();
  const now = Date.now();
  const clock = vi.spyOn(Date, 'now').mockImplementation(() => now + 61_000);
  try {
    expect(await screen.findByText('Update available', undefined, { timeout: 8000 })).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Install update' }));
    expect(await screen.findByRole('alertdialog')).toBeTruthy();
  } finally {
    clock.mockRestore();
  }
});

it('shows a stopped update as no failure, and offers it again', async () => {
  vi.mocked(getFirmware).mockResolvedValue({ ...firmware, aborted: true, error: 'aborted' });
  show(<FirmwareTab deviceId="0x1" />);
  expect(await screen.findByText('The update was stopped.')).toBeTruthy();
  expect(screen.queryByText('The update failed')).toBeNull();
  expect(screen.getByRole('button', { name: 'Install update' }).hasAttribute('disabled')).toBe(false);
});

it('does not claim 0 % while the progress is unknown', async () => {
  vi.mocked(getFirmware).mockResolvedValue({ ...firmware, state: 'updating' });
  show(<FirmwareTab deviceId="0x1" />);
  const bar = await screen.findByRole('progressbar', { name: 'Installing' });
  expect(bar.hasAttribute('aria-valuenow')).toBe(false);
  expect(screen.getByRole('status').textContent).toBe('Installing');
});

it('keeps what it shows when asking again fails', async () => {
  vi.mocked(getFirmware).mockResolvedValueOnce(firmware).mockRejectedValue(new Error('Attraccess is away'));
  show(<FirmwareTab deviceId="0x1" />);
  expect(await screen.findByText('Attraccess is away', undefined, { timeout: 8000 })).toBeTruthy();
  expect(screen.getByRole('button', { name: 'Install update' })).toBeTruthy();
  cleanup();
  vi.mocked(getDevice).mockRejectedValue(new Error('This device does not exist.'));
  show(<ZigbeeSection deviceId="0x1" />);
  expect(await screen.findByText('This device does not exist.')).toBeTruthy();
});
