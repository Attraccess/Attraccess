// @vitest-environment jsdom
// The Batteries tab and the device list's chips: every battery lowest first (unknown last, never 0), searchable, and
// a device's lowest battery and active alarms next to its health.
import '@testing-library/jest-dom/vitest';
import { cleanup, configure, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { AlarmOverviewRow, BatteryOverviewRow } from './devices/api';
import { node, nodeList, status } from './test-utils/fixtures';
import { ALL_KEYS, renderMatter, signIn } from './test-utils/renderMatter';

const api = vi.hoisted(() => ({ getSettings: vi.fn(), getStatus: vi.fn() }));
const devices = vi.hoisted(() => ({ listNodes: vi.fn(), getOverview: vi.fn() }));
vi.mock('./api', () => api);
vi.mock('./devices/api', async (original) => ({ ...(await original<typeof import('./devices/api')>()), ...devices }));
vi.mock('./fabric/api', () => ({ getFabricStatus: vi.fn().mockResolvedValue(null) }));

configure({ testIdAttribute: 'data-cy' });

const battery = (nodeId: string, name: string, overrides: Partial<BatteryOverviewRow> = {}): BatteryOverviewRow => ({
  nodeId,
  endpointId: 1,
  name,
  health: 'reachable',
  percent: null,
  chargeLevel: 'ok',
  replacementNeeded: false,
  chargingFault: null,
  batteryType: null,
  lastReplaced: null,
  attention: false,
  ...overrides,
});

const alarm: AlarmOverviewRow = {
  nodeId: '2',
  endpointId: 1,
  name: 'Kitchen',
  profileKey: 'smokeCoAlarm',
  valueKey: 'smokeState',
  labelKey: 'profiles.smokeCoAlarm.values.smokeState',
  value: 'critical',
};

beforeEach(() => {
  signIn(...ALL_KEYS);
  api.getStatus.mockResolvedValue(status());
  api.getSettings.mockResolvedValue(null);
  devices.listNodes.mockResolvedValue(
    nodeList(node('1', { nodeLabel: 'Front door' }), node('2', { nodeLabel: 'Kitchen' })),
  );
  // The server sends them lowest first.
  devices.getOverview.mockResolvedValue({
    batteries: [
      battery('1', 'Front door', { percent: 8, chargeLevel: 'critical', attention: true, replacementNeeded: true }),
      battery('2', 'Kitchen', { percent: 64 }),
      battery('3', 'Workshop', { chargeLevel: 'warning', attention: true, lastReplaced: '2026-12-01T08:00:00.000Z' }),
    ],
    alarms: [alarm],
  });
});

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

const rowNames = () =>
  within(screen.getByTestId('matter-batteries-table'))
    .getAllByTestId('matter-battery-device')
    .map((cell) => cell.textContent);

const row = (nodeId: string) => screen.getByTestId(`matter-battery-row-${nodeId}-1`);

describe('the Batteries tab', () => {
  it('lists every battery lowest first, one with only its charge level by that level, never as 0', async () => {
    renderMatter('/matter/batteries');
    await waitFor(() => expect(rowNames()).toEqual(['Front door', 'Workshop', 'Kitchen']));
    const chips = screen.getAllByTestId('matter-battery-chip');
    expect(chips.map((chip) => chip.textContent)).toEqual(['Battery 8%', 'Battery Low', 'Battery 64%']);
    expect(chips[0]).toHaveAttribute('data-attention', 'true');
  });

  it('sorts an unknown charge last and reads whatever is not reported as "unknown"', async () => {
    devices.getOverview.mockResolvedValue({
      batteries: [
        battery('4', 'Attic', { chargeLevel: null, replacementNeeded: null }),
        battery('2', 'Kitchen', { percent: 64, batteryType: '4 × AA' }),
      ],
      alarms: [],
    });
    renderMatter('/matter/batteries');
    await waitFor(() => expect(rowNames()).toEqual(['Kitchen', 'Attic']));
    expect(within(row('2')).getByTestId('matter-battery-type')).toHaveTextContent('4 × AA');
    const attic = within(row('4'));
    expect(attic.getByTestId('matter-battery-chip')).toHaveTextContent('Battery unknown');
    expect(attic.getByTestId('matter-battery-type')).toHaveTextContent('unknown');
    // Charge, level, type, replacement and last replaced: all unknown, none as a dash or "not seen".
    expect(attic.getAllByText(/unknown/)).toHaveLength(5);
    expect(row('4')).not.toHaveTextContent('–');
  });

  it('shows a charging fault in yellow like the device page, and only a critical charge in red', async () => {
    devices.getOverview.mockResolvedValue({
      batteries: [
        battery('1', 'Front door', { percent: 5, chargeLevel: 'critical', attention: true }),
        battery('2', 'Kitchen', { percent: 64, chargingFault: true, attention: true }),
      ],
      alarms: [],
    });
    renderMatter('/matter/batteries');
    await waitFor(() => expect(rowNames()).toEqual(['Front door', 'Kitchen']));
    expect(within(row('1')).getByTestId('matter-battery-chip')).toHaveClass('chip--danger');
    const fault = within(row('2')).getByTestId('matter-battery-chip');
    expect(fault).toHaveClass('chip--warning');
    expect(fault).not.toHaveClass('chip--danger');
  });

  it('sorts by health with the worst first', async () => {
    devices.getOverview.mockResolvedValue({
      batteries: [
        battery('1', 'Front door', { health: 'reachable' }),
        battery('2', 'Kitchen', { health: 'unreachable' }),
        battery('3', 'Workshop', { health: 'stale' }),
      ],
      alarms: [],
    });
    renderMatter('/matter/batteries?batteries.sort=health:asc');
    await waitFor(() => expect(rowNames()).toEqual(['Kitchen', 'Workshop', 'Front door']));
  });

  it('searches by device name', async () => {
    const user = userEvent.setup();
    renderMatter('/matter/batteries');
    await waitFor(() => expect(rowNames()).toHaveLength(3));
    await user.type(screen.getByRole('searchbox'), 'kitch');
    await waitFor(() => expect(rowNames()).toEqual(['Kitchen']));
  });

  it('opens a device from its row', async () => {
    const user = userEvent.setup();
    renderMatter('/matter/batteries');
    await waitFor(() => expect(rowNames()).toHaveLength(3));
    await user.click(screen.getAllByTestId('matter-battery-device')[2]);
    await waitFor(() => expect(screen.getByTestId('location')).toHaveTextContent('/matter/devices/2'));
  });
});

describe('the device list', () => {
  it('shows a device’s worst battery, also when that one reports only its charge level', async () => {
    devices.getOverview.mockResolvedValue({
      batteries: [
        battery('1', 'Front door', { percent: 40 }),
        { ...battery('1', 'Front door', { chargeLevel: 'critical', attention: true }), endpointId: 2 },
      ],
      alarms: [],
    });
    renderMatter('/matter/devices');
    const cards = await screen.findAllByTestId('matter-node');
    const front = cards.find((card) => card.dataset.nodeId === '1') as HTMLElement;
    expect(await within(front).findByTestId('matter-battery-chip')).toHaveTextContent('Battery Critical');
  });

  it('shows each device’s lowest battery and its active alarms next to its health', async () => {
    renderMatter('/matter/devices');
    const cards = await screen.findAllByTestId('matter-node');
    const front = cards.find((card) => card.dataset.nodeId === '1') as HTMLElement;
    const kitchen = cards.find((card) => card.dataset.nodeId === '2') as HTMLElement;
    expect(await within(front).findByTestId('matter-battery-chip')).toHaveTextContent('Battery 8%');
    expect(within(front).queryByTestId('matter-alarm-chip')).not.toBeInTheDocument();
    expect(within(kitchen).getByTestId('matter-alarm-chip')).toHaveTextContent('Alarm: Smoke');
  });

  it('shows the devices without chips when the overview cannot be read', async () => {
    devices.getOverview.mockRejectedValue(new Error('offline'));
    renderMatter('/matter/devices');
    expect(await screen.findAllByTestId('matter-node')).toHaveLength(2);
    expect(screen.queryByTestId('matter-battery-chip')).not.toBeInTheDocument();
  });
});
