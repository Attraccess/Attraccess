// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { cleanup, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { ReactNode } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { getFirmware, getMqttState, listDevices, reprobeDevice, storeAdminPassword, type ShellyDevice } from '../api';
import { AdminPasswordSection } from './AdminPasswordSection';
import { ConnectionSection } from './ConnectionSection';
import { DiagnosticsTab } from './DiagnosticsTab';
import { FirmwareTab } from './FirmwareTab';
import { MqttSection } from './MqttSection';

vi.mock('../api', async (original) => ({
  ...(await original<typeof import('../api')>()),
  listDevices: vi.fn(),
  reprobeDevice: vi.fn(),
  storeAdminPassword: vi.fn(),
  getFirmware: vi.fn(),
  getMqttState: vi.fn(),
  getMqttProvisioning: vi.fn(() => new Promise(() => undefined)),
  listMqttServers: vi.fn(() => new Promise(() => undefined)),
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

/** The host's device page: every piece under the host's one query client. */
function renderPage(children: ReactNode) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(<QueryClientProvider client={client}>{children}</QueryClientProvider>);
}

describe('the pieces of a Shelly device page', () => {
  it('finds the plugin record by the hardware ID the host uses', async () => {
    vi.mocked(listDevices).mockResolvedValue([{ ...device, hardwareId: 'OTHER', id: 1 }, device]);
    renderPage(<AdminPasswordSection deviceId="A0B1C2D3E4F5" onSaved={() => undefined} />);
    // A protected device without a stored password is asked for the password, not offered a new one.
    expect(await screen.findByRole('button', { name: 'Check and store' })).toBeInTheDocument();
  });

  it('offers a new admin password once one is stored', async () => {
    vi.mocked(listDevices).mockResolvedValue([{ ...device, adminPasswordState: 'stored' }]);
    renderPage(<AdminPasswordSection deviceId="A0B1C2D3E4F5" onSaved={() => undefined} />);
    expect(await screen.findByRole('button', { name: 'Save password' })).toBeInTheDocument();
  });

  it('asks for the admin password before the MQTT settings and the diagnostics', async () => {
    vi.mocked(listDevices).mockResolvedValue([device]);
    renderPage(
      <>
        <MqttSection deviceId="A0B1C2D3E4F5" />
        <DiagnosticsTab deviceId="A0B1C2D3E4F5" />
      </>,
    );
    expect(await screen.findAllByText('Admin password needed')).toHaveLength(2);
    // The pieces of one page share one load of the device.
    expect(listDevices).toHaveBeenCalledTimes(1);
  });

  it('says so when the plugin does not know the device', async () => {
    vi.mocked(listDevices).mockResolvedValue([]);
    renderPage(<MqttSection deviceId="UNKNOWN" />);
    expect(await screen.findByText('This Shelly is not known to the Shelly plugin (yet).')).toBeInTheDocument();
  });

  it('says so when the device list cannot be loaded', async () => {
    vi.mocked(listDevices).mockRejectedValue(new Error('Server unavailable'));
    renderPage(<MqttSection deviceId="A0B1C2D3E4F5" />);
    expect(await screen.findByText('Server unavailable')).toBeInTheDocument();
  });

  it('unlocks the MQTT section as soon as the admin password is stored, without a page reload', async () => {
    const user = userEvent.setup();
    const stored = { ...device, adminPasswordState: 'stored' as const };
    vi.mocked(listDevices).mockResolvedValueOnce([device]).mockResolvedValue([stored]);
    vi.mocked(storeAdminPassword).mockResolvedValue(stored);
    vi.mocked(getMqttState).mockReturnValue(new Promise(() => undefined));
    const saved = vi.fn();
    renderPage(
      <>
        <section data-testid="connection">
          <ConnectionSection deviceId="A0B1C2D3E4F5" />
        </section>
        <AdminPasswordSection deviceId="A0B1C2D3E4F5" onSaved={saved} />
        <section data-testid="mqtt">
          <MqttSection deviceId="A0B1C2D3E4F5" />
        </section>
      </>,
    );
    const mqtt = await screen.findByTestId('mqtt');
    expect(await within(mqtt).findByText('Admin password needed')).toBeInTheDocument();
    expect(within(screen.getByTestId('connection')).getByText('Password missing')).toBeInTheDocument();

    await user.type(screen.getByLabelText(/Admin password/), 'secret');
    await user.click(screen.getByRole('button', { name: 'Check and store' }));

    await waitFor(() => expect(within(mqtt).queryByText('Admin password needed')).not.toBeInTheDocument());
    expect(storeAdminPassword).toHaveBeenCalledWith(7, 'secret');
    expect(saved).toHaveBeenCalledOnce();
    // The MQTT settings load now, and the connection card shows the stored password too.
    await waitFor(() => expect(getMqttState).toHaveBeenCalledWith(7));
    expect(within(screen.getByTestId('connection')).getByText('Password stored')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Save password' })).toBeInTheDocument();
  });

  it('locks the Firmware tab right away when the firmware check finds the stored password rejected', async () => {
    const stored = { ...device, adminPasswordState: 'stored' as const };
    vi.mocked(listDevices)
      .mockResolvedValueOnce([stored])
      .mockResolvedValue([{ ...stored, adminPasswordState: 'rejected' }]);
    vi.mocked(getFirmware).mockRejectedValue(new Error('The device rejected the stored admin password.'));
    renderPage(<FirmwareTab deviceId="A0B1C2D3E4F5" />);

    expect(await screen.findByText('Admin password needed')).toBeInTheDocument();
    expect(getFirmware).toHaveBeenCalledExactlyOnceWith(7);
    expect(listDevices).toHaveBeenCalledTimes(2);
  });
});

describe('the Shelly connection section', () => {
  const probeError = () => document.querySelector('[data-cy="shelly-probe-error"]');
  const connection = (overrides: Partial<ShellyDevice>) => {
    vi.mocked(listDevices).mockResolvedValue([{ ...device, ...overrides }]);
    renderPage(<ConnectionSection deviceId="A0B1C2D3E4F5" />);
  };

  it('shows address, model, generation and auth of a reachable device and probes it again', async () => {
    const user = userEvent.setup();
    connection({ adminPasswordState: 'stored', lastProbeAt: '2026-12-01T10:00:00Z' });
    expect(await screen.findByText('192.0.2.7')).toBeInTheDocument();
    expect(screen.getByText('Plus1 · Gen 2+')).toBeInTheDocument();
    expect(screen.getByText('Password stored')).toBeInTheDocument();
    expect(probeError()).toBeNull();

    vi.mocked(reprobeDevice).mockResolvedValue(device);
    await user.click(screen.getByRole('button', { name: 'Re-probe device' }));
    expect(reprobeDevice).toHaveBeenCalledExactlyOnceWith(7);
    // The probe result is loaded again.
    await waitFor(() => expect(listDevices).toHaveBeenCalledTimes(2));
  });

  it('labels a Gen1 device without a model and without authentication', async () => {
    connection({ generation: 1, model: null, authState: 'none' });
    expect(await screen.findByText('— · Gen 1')).toBeInTheDocument();
    expect(screen.getByText('No auth')).toBeInTheDocument();
  });

  it('says why an unreachable device of unknown generation could not be probed', async () => {
    connection({ generation: null, authState: 'unknown', lastProbeError: 'timeout', ipAddress: 'unknown:7' });
    expect(await screen.findByText('Plus1 · Unknown')).toBeInTheDocument();
    expect(screen.getByText('Address unknown')).toBeInTheDocument();
    expect(probeError()).toHaveTextContent('Probe failed: timeout');
    // Only a device that needs its admin password first cannot be probed from here.
    expect(screen.getByRole('button', { name: 'Re-probe device' })).toBeInTheDocument();
  });

  it('shows why a probe failed and keeps the card', async () => {
    const user = userEvent.setup();
    connection({ adminPasswordState: 'stored' });
    vi.mocked(reprobeDevice).mockRejectedValue(new Error('Device did not answer'));
    await user.click(await screen.findByRole('button', { name: 'Re-probe device' }));
    expect(await screen.findByText('Device did not answer')).toBeInTheDocument();
    expect(screen.getByText('192.0.2.7')).toBeInTheDocument();
  });

  it('offers no probe for a protected device whose password is rejected', async () => {
    connection({ adminPasswordState: 'rejected' });
    expect(await screen.findByText('Password rejected')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Re-probe device' })).not.toBeInTheDocument();
  });
});
