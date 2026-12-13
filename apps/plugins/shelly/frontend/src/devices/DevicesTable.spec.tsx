// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest';
import { cleanup, render, screen, within } from '@testing-library/react';
import type { ComponentProps } from 'react';
import { MemoryRouter } from 'react-router-dom';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { getFlowsUsingDevice, reprobeDevice, type FirmwareOverviewEntry, type ShellyDevice } from '../api';
import { DevicesTable } from './DevicesTable';

vi.mock('../api', async (original) => ({
  ...(await original<typeof import('../api')>()),
  reprobeDevice: vi.fn(),
  getFlowsUsingDevice: vi.fn(),
}));

// Vitest runs without globals here, so testing-library's auto-cleanup is off.
afterEach(() => {
  cleanup();
  vi.resetAllMocks();
});

type Handlers = Pick<
  ComponentProps<typeof DevicesTable>,
  | 'setInfoDevice'
  | 'setFirmwareDevice'
  | 'setMqttDevice'
  | 'setAuthDevice'
  | 'setStorePasswordDevice'
  | 'onDelete'
  | 'withRowBusy'
>;

const baseDevice: ShellyDevice = {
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

function handlers(): Handlers {
  return {
    setInfoDevice: vi.fn(),
    setFirmwareDevice: vi.fn(),
    setMqttDevice: vi.fn(),
    setAuthDevice: vi.fn(),
    setStorePasswordDevice: vi.fn(),
    onDelete: vi.fn(async () => undefined),
    withRowBusy: vi.fn(async (_id: number, action: () => Promise<unknown>) => {
      await action();
    }),
  };
}

function renderTable({
  devices,
  firmware = {},
  rowBusyId = null,
  actions,
}: {
  devices: ShellyDevice[];
  firmware?: Record<number, FirmwareOverviewEntry>;
  rowBusyId?: number | null;
  actions: Handlers;
}) {
  return render(
    <DevicesTable devices={devices} firmware={firmware} rowBusyId={rowBusyId} onAdd={vi.fn()} {...actions} />,
    // The table keeps its sort and search in the URL.
    { wrapper: MemoryRouter },
  );
}

function row(id: number) {
  const element = document.querySelector<HTMLElement>(`[data-cy="shelly-device-row-${id}"]`);
  if (!element) throw new Error(`device row ${id} was not rendered`);
  return within(element);
}

describe('DevicesTable', () => {
  it('summarises a healthy device with its model, generation, auth state, and pending update', () => {
    const firmware: Record<number, FirmwareOverviewEntry> = {
      7: {
        deviceId: 7,
        error: null,
        status: {
          generation: 2,
          currentVersion: '1.3.0',
          available: { stable: '1.4.0', beta: null },
          hasUpdate: true,
          state: 'idle',
          fetchedAt: '2026-09-22T10:00:00Z',
        },
      },
    };
    renderTable({ devices: [baseDevice], firmware, actions: handlers() });

    const cells = row(7);
    expect(cells.getByTitle('Workshop light')).toHaveTextContent('Workshop light');
    expect(cells.getAllByText('192.0.2.7')).toHaveLength(2);
    expect(cells.getByTitle('Plus1')).toHaveTextContent('Plus1');
    expect(cells.getByText('Gen 2+')).toBeInTheDocument();
    expect(cells.getByText('Password stored')).toBeInTheDocument();
    expect(cells.getByRole('button', { name: 'Firmware update available: 1.4.0' })).toBeInTheDocument();
    expect(cells.getByText('1.4.0 available')).toBeInTheDocument();
    expect(cells.queryByRole('button', { name: /Probe failed/ })).not.toBeInTheDocument();
  });

  it('labels Gen1, unknown-generation, and model-less devices and surfaces probe errors', () => {
    const devices: ShellyDevice[] = [
      { ...baseDevice, id: 1, name: 'Old relay', generation: 1, model: null, authState: 'none' },
      {
        ...baseDevice,
        id: 2,
        name: 'Mystery box',
        generation: null,
        authState: 'unknown',
        lastProbeError: 'timeout',
      },
    ];
    renderTable({ devices, actions: handlers() });

    expect(row(1).getByText('Gen 1')).toBeInTheDocument();
    expect(row(1).getByText('—')).toBeInTheDocument();
    expect(row(1).getByText('No auth')).toBeInTheDocument();
    expect(row(2).getAllByText('Unknown')).toHaveLength(2);
    expect(row(2).getByRole('button', { name: 'Probe failed: timeout' })).toBeInTheDocument();
    expect(row(2).queryByRole('button', { name: /Firmware update available/ })).not.toBeInTheDocument();
  });

  it('says why a device that never answered is missing in flows', () => {
    renderTable({ devices: [baseDevice, { ...baseDevice, id: 8, hardwareId: null }], actions: handlers() });

    const name = /^Not available in flows yet/;
    expect(row(7).queryByRole('button', { name })).not.toBeInTheDocument();
    expect(row(8).getByRole('button', { name })).toBeInTheDocument();
  });

  it('does not show the stand-in for an address another device took over', () => {
    renderTable({ devices: [{ ...baseDevice, ipAddress: 'unknown:7' }], actions: handlers() });

    expect(row(7).getAllByText('Address unknown')).toHaveLength(2);
  });

  it('marks only the busy row as pending', () => {
    const devices = [baseDevice, { ...baseDevice, id: 8, name: 'Second light' }];
    renderTable({ devices, rowBusyId: 7, actions: handlers() });

    expect(row(7).getByRole('button', { name: 'Actions for Workshop light' })).toBeDisabled();
    expect(row(8).getByRole('button', { name: 'Actions for Second light' })).toBeEnabled();
  });

  it('routes every row action to the matching device', async () => {
    const user = userEvent.setup();
    const actions = handlers();
    vi.mocked(reprobeDevice).mockResolvedValue(baseDevice);
    vi.mocked(getFlowsUsingDevice).mockResolvedValue([]);
    renderTable({ devices: [baseDevice], actions });

    const chooseFromMenu = async (name: RegExp) => {
      await user.click(row(7).getByRole('button', { name: 'Actions for Workshop light' }));
      await user.click(await screen.findByRole('menuitem', { name }));
    };
    await chooseFromMenu(/View device info/);
    expect(actions.setInfoDevice).toHaveBeenCalledWith(baseDevice);
    await chooseFromMenu(/Manage firmware/);
    expect(actions.setFirmwareDevice).toHaveBeenCalledWith(baseDevice);
    await chooseFromMenu(/^Configure MQTT/);
    expect(actions.setMqttDevice).toHaveBeenCalledWith(baseDevice);
    await chooseFromMenu(/Set admin password/);
    expect(actions.setAuthDevice).toHaveBeenCalledWith(baseDevice);
    await chooseFromMenu(/Re-probe device/);
    expect(actions.withRowBusy).toHaveBeenCalledWith(7, expect.any(Function));
    expect(reprobeDevice).toHaveBeenCalledWith(7);
    await chooseFromMenu(/Delete device/);
    expect(actions.onDelete).not.toHaveBeenCalled();
    const dialog = await screen.findByRole('alertdialog');
    expect(dialog).toHaveTextContent('Remove Workshop light (192.0.2.7) from the registry?');
    await user.click(within(dialog).getByRole('button', { name: 'Delete' }));
    expect(actions.onDelete).toHaveBeenCalledWith(baseDevice);
  });

  it.each([
    ['missing', 'Password missing'],
    ['rejected', 'Password rejected'],
  ] as const)(
    'offers only "Store admin password" and "Delete" for a protected device whose password is %s',
    async (adminPasswordState, label) => {
      const user = userEvent.setup();
      const actions = handlers();
      const locked: ShellyDevice = { ...baseDevice, adminPasswordState };
      renderTable({ devices: [locked], actions });

      expect(row(7).getByText(label)).toBeInTheDocument();
      await user.click(row(7).getByRole('button', { name: 'Actions for Workshop light' }));
      const items = (await screen.findAllByRole('menuitem')).map((item) => item.textContent?.trim());
      expect(items).toEqual(['Store admin password', 'Delete device']);

      await user.click(screen.getByRole('menuitem', { name: /Store admin password/ }));
      expect(actions.setStorePasswordDevice).toHaveBeenCalledWith(locked);
    },
  );

  it('shows the normal actions without "Store admin password" for open and unlocked devices', async () => {
    const user = userEvent.setup();
    const devices: ShellyDevice[] = [
      { ...baseDevice, id: 1, name: 'Open relay', authState: 'none', adminPasswordState: 'missing' },
      { ...baseDevice, id: 2, name: 'Unlocked relay' },
    ];
    renderTable({ devices, actions: handlers() });

    for (const [id, name] of [
      [1, 'Open relay'],
      [2, 'Unlocked relay'],
    ] as const) {
      await user.click(row(id).getByRole('button', { name: `Actions for ${name}` }));
      const items = (await screen.findAllByRole('menuitem')).map((item) => item.textContent?.trim());
      expect(items).toEqual([
        'View device info',
        'Manage firmware',
        'Configure MQTT',
        'Set admin password',
        'Re-probe device',
        'Delete device',
      ]);
      await user.keyboard('{Escape}');
    }
  });
});
