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
  replacementDescription: null,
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

describe('the Batteries tab', () => {
  it('lists every battery lowest first, an unknown charge last and as "unknown", never 0', async () => {
    renderMatter('/matter/batteries');
    await waitFor(() => expect(rowNames()).toEqual(['Front door', 'Kitchen', 'Workshop']));
    const chips = screen.getAllByTestId('matter-battery-chip');
    expect(chips.map((chip) => chip.textContent)).toEqual(['Battery 8%', 'Battery 64%', 'Battery Low']);
    expect(chips[0]).toHaveAttribute('data-attention', 'true');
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
    await user.click(screen.getAllByTestId('matter-battery-device')[1]);
    await waitFor(() => expect(screen.getByTestId('location')).toHaveTextContent('/matter/devices/2'));
  });
});

describe('the device list', () => {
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
