// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest';
import { cleanup, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, expect, it, vi } from 'vitest';
import { getDeviceInfo, listDevices, listFirmware, type ShellyDevice } from '../api';
import { DevicesPage } from './DevicesPage';

vi.mock('../api', async (original) => ({
  ...(await original<typeof import('../api')>()),
  listDevices: vi.fn(),
  listFirmware: vi.fn(),
  getDeviceInfo: vi.fn(),
}));

// Vitest runs without globals here, so testing-library's auto-cleanup is off.
afterEach(() => {
  cleanup();
  vi.resetAllMocks();
});

const stored: ShellyDevice = {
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

it('reloads the rows when the firmware check failed, so a password it rejected locks the row right away', async () => {
  vi.mocked(listDevices)
    .mockResolvedValueOnce([stored])
    .mockResolvedValue([{ ...stored, adminPasswordState: 'rejected' }]);
  vi.mocked(listFirmware).mockResolvedValue([
    { deviceId: 7, status: null, error: 'The device rejected the stored admin password.' },
  ]);

  render(
    <MemoryRouter>
      <DevicesPage />
    </MemoryRouter>,
  );

  expect(await screen.findByText('Password rejected')).toBeInTheDocument();
  expect(listDevices).toHaveBeenCalledTimes(2);
  expect(listFirmware).toHaveBeenCalledTimes(1);
});

it('does not reload the rows when every firmware check succeeded', async () => {
  vi.mocked(listDevices).mockResolvedValue([stored]);
  vi.mocked(listFirmware).mockResolvedValue([
    {
      deviceId: 7,
      status: {
        generation: 2,
        currentVersion: '1.0.0',
        available: { stable: null, beta: null },
        hasUpdate: false,
        state: 'idle',
        fetchedAt: 'now',
      },
      error: null,
    },
  ]);

  render(
    <MemoryRouter>
      <DevicesPage />
    </MemoryRouter>,
  );

  await waitFor(() => expect(listFirmware).toHaveBeenCalledTimes(1));
  expect(await screen.findByText('Password stored')).toBeInTheDocument();
  expect(listDevices).toHaveBeenCalledTimes(1);
  expect(getDeviceInfo).not.toHaveBeenCalled();
});
