// @vitest-environment jsdom
import { useTranslationState } from '@attraccess/plugins-frontend-ui';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import type { ReactNode } from 'react';
import { MemoryRouter } from 'react-router-dom';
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
  online: true,
};

const show = (node: ReactNode) =>
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <MemoryRouter>{node}</MemoryRouter>
    </QueryClientProvider>,
  );

beforeEach(() => vi.resetAllMocks());
afterEach(cleanup);

it('installs an update only after a confirmation that warns about the device switching off', async () => {
  vi.mocked(getFirmware).mockResolvedValue(firmware);
  vi.mocked(installFirmware).mockResolvedValue(undefined);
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
  vi.mocked(abortFirmware).mockResolvedValue(undefined);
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
}, 10_000);

it('says so when a device has no firmware updates, or they cannot be read', async () => {
  vi.mocked(getFirmware).mockResolvedValue({ ...firmware, supported: false });
  show(<FirmwareTab deviceId="0x1" />);
  expect(await screen.findByText('This device has no firmware updates.')).toBeTruthy();
  cleanup();
  vi.mocked(getFirmware).mockRejectedValue(new Error('Zigbee2MQTT is away'));
  show(<FirmwareTab deviceId="0x1" />);
  expect(await screen.findByText('Zigbee2MQTT is away')).toBeTruthy();
});

it('forces a removal only after a confirmation', async () => {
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
  vi.mocked(forceRemoveDevice).mockResolvedValue(undefined);
  show(<ZigbeeSection deviceId="0x1" />);
  expect(await screen.findByText('120 / 255')).toBeTruthy();
  expect(screen.getByText('Mains (single phase)')).toBeTruthy();
  fireEvent.click(screen.getByRole('button', { name: 'Force removal' }));
  expect(await screen.findByText(/forgets the device without telling it/)).toBeTruthy();
  expect(forceRemoveDevice).not.toHaveBeenCalled();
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
