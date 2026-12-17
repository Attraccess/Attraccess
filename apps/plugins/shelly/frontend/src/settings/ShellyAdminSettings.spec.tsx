// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest';
import { cleanup, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Route, Routes, useLocation } from 'react-router-dom';
import { afterEach, expect, it, vi } from 'vitest';
import { listDevices, listFirmware, type ShellyDevice } from '../api';
import { ShellyAdminSettings } from './ShellyAdminSettings';

vi.mock('../api', async (original) => ({
  ...(await original<typeof import('../api')>()),
  listDevices: vi.fn(),
  listFirmware: vi.fn(),
}));

// Vitest runs without globals here, so testing-library's auto-cleanup is off.
afterEach(() => {
  cleanup();
  vi.resetAllMocks();
});

const device: ShellyDevice = {
  hardwareId: 'A0B1C2D3E4F5',
  id: 7,
  name: 'Workshop light',
  ipAddress: '192.0.2.7',
  generation: 2,
  model: 'Plus1',
  authState: 'none',
  adminPasswordState: 'missing',
  lastProbeAt: null,
  lastProbeError: null,
  createdAt: '2026-12-01',
  updatedAt: '2026-12-01',
};

function Where() {
  return <span data-testid="where">{useLocation().pathname}</span>;
}

it('lists the firmware of every device and opens the Firmware tab of the device page', async () => {
  vi.mocked(listDevices).mockResolvedValue([device]);
  vi.mocked(listFirmware).mockResolvedValue([
    {
      deviceId: 7,
      error: null,
      status: {
        generation: 2,
        currentVersion: '1.4.4',
        available: { stable: '1.5.1', beta: null },
        hasUpdate: true,
        state: 'idle',
        fetchedAt: '2026-12-01T10:00:00.000Z',
      },
    },
  ]);
  const user = userEvent.setup();
  render(
    <MemoryRouter initialEntries={['/settings']}>
      <Routes>
        <Route path="/settings" element={<ShellyAdminSettings />} />
        <Route path="*" element={<Where />} />
      </Routes>
    </MemoryRouter>,
  );

  expect(await screen.findByText('Workshop light')).toBeInTheDocument();
  expect(await screen.findByText(/1\.5\.1 available/)).toBeInTheDocument();
  await user.click(screen.getByRole('button', { name: 'Firmware' }));
  expect(await screen.findByTestId('where')).toHaveTextContent('/devices/shelly/A0B1C2D3E4F5/firmware');
});
