// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest';
import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { listDevices, type ShellyDevice } from '../api';
import { AdminPasswordSection } from './AdminPasswordSection';
import { DiagnosticsTab } from './DiagnosticsTab';
import { MqttSection } from './MqttSection';

vi.mock('../api', async (original) => ({
  ...(await original<typeof import('../api')>()),
  listDevices: vi.fn(),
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
  authState: 'required',
  adminPasswordState: 'missing',
  lastProbeAt: null,
  lastProbeError: null,
  createdAt: '2026-12-01',
  updatedAt: '2026-12-01',
};

describe('the pieces of a Shelly device page', () => {
  it('finds the plugin record by the hardware ID the host uses', async () => {
    vi.mocked(listDevices).mockResolvedValue([{ ...device, hardwareId: 'OTHER', id: 1 }, device]);
    render(<AdminPasswordSection deviceId="A0B1C2D3E4F5" onSaved={() => undefined} />);
    // A protected device without a stored password is asked for the password, not offered a new one.
    expect(await screen.findByRole('button', { name: 'Check and store' })).toBeInTheDocument();
  });

  it('offers a new admin password once one is stored', async () => {
    vi.mocked(listDevices).mockResolvedValue([{ ...device, adminPasswordState: 'stored' }]);
    render(<AdminPasswordSection deviceId="A0B1C2D3E4F5" onSaved={() => undefined} />);
    expect(await screen.findByRole('button', { name: 'Save password' })).toBeInTheDocument();
  });

  it('asks for the admin password before the MQTT settings and the diagnostics', async () => {
    vi.mocked(listDevices).mockResolvedValue([device]);
    render(
      <>
        <MqttSection deviceId="A0B1C2D3E4F5" />
        <DiagnosticsTab deviceId="A0B1C2D3E4F5" />
      </>,
    );
    expect(await screen.findAllByText('Admin password needed')).toHaveLength(2);
  });

  it('says so when the plugin does not know the device', async () => {
    vi.mocked(listDevices).mockResolvedValue([]);
    render(<MqttSection deviceId="UNKNOWN" />);
    expect(await screen.findByText('This Shelly is not known to the Shelly plugin (yet).')).toBeInTheDocument();
  });
});
