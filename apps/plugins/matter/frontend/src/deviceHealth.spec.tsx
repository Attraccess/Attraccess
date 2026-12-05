// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest';
import { cleanup, configure, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { HistoryEntry, NodeHealthView } from './devices/api';
import { deviceHealthLevel } from './health/DeviceHealthCard';
import { detail, endpoint, node, stateEntry, status } from './test-utils/fixtures';
import { renderMatter, signIn, ALL_KEYS } from './test-utils/renderMatter';

const api = vi.hoisted(() => ({
  getSettings: vi.fn(),
  getStatus: vi.fn(),
  saveSettings: vi.fn(),
  removeSettings: vi.fn(),
  reconnect: vi.fn(),
}));
const devices = vi.hoisted(() => ({
  listNodes: vi.fn(),
  getNode: vi.fn(),
  getEndpointState: vi.fn(),
  getNodeHistory: vi.fn(),
  getReconciliation: vi.fn(),
}));
vi.mock('./api', () => api);
vi.mock('./devices/api', async (original) => ({ ...(await original<typeof import('./devices/api')>()), ...devices }));
vi.mock('./fabric-backup/api', () => ({ getFabricStatus: vi.fn().mockResolvedValue(null) }));
vi.mock('./fabric-backup/FabricBackupSection', () => ({ FabricBackupSection: () => null }));

configure({ testIdAttribute: 'data-cy' });

const health = (overrides: Partial<NodeHealthView> = {}): NodeHealthView => ({
  state: 'reachable',
  since: '2026-12-01T12:00:00.000Z',
  reason: 'subscription_established',
  lastContactAt: '2026-12-01T12:00:00.000Z',
  connectionState: 'connected',
  subscriptionActive: true,
  maxIntervalSec: 60,
  intermittent: false,
  icd: null,
  silenceWindowMs: 90_000,
  lastRecoveredAt: null,
  fault: null,
  recovering: null,
  ...overrides,
});

const entry = (id: string, overrides: Partial<HistoryEntry> = {}): HistoryEntry => ({
  id,
  at: '2026-12-01T12:00:00.000Z',
  action: 'matter.lock_operated',
  outcome: 'succeeded',
  category: 'security',
  origin: 'keypad',
  observation: 'live',
  deviceTimestamp: '2026-12-01T11:59:59.000Z',
  endpointRef: 'endpoint-1',
  details: { lockOperationType: 1 },
  ...overrides,
});

beforeEach(() => {
  signIn(...ALL_KEYS);
  api.getStatus.mockResolvedValue(status());
  api.getSettings.mockResolvedValue(null);
  devices.listNodes.mockResolvedValue([]);
  devices.getEndpointState.mockResolvedValue({ endpointRef: 'endpoint-1', states: [], capabilities: [] });
  devices.getNodeHistory.mockResolvedValue({ status: 'ok', items: [], nextCursor: null });
  devices.getReconciliation.mockResolvedValue({
    lastStartedAt: null,
    lastFinishedAt: null,
    lastResult: null,
    lastSummary: null,
    sidecarFabricId: null,
    events: {},
  });
});

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

describe('device health', () => {
  it('shows a sleeping device as sleeping, distinct from an unreachable one, in the list', async () => {
    devices.listNodes.mockResolvedValue([
      node('node-1', { health: health({ state: 'sleeping', intermittent: true }) }),
      node('node-2', { health: health({ state: 'unreachable' }) }),
    ]);
    renderMatter('/matter/devices');
    expect(await screen.findByTestId('matter-health-sleeping')).toHaveTextContent('Sleeping');
    expect(screen.getByTestId('matter-health-unreachable')).toHaveTextContent('Unreachable');
    expect(screen.queryByTestId('matter-reachability-reachable')).not.toBeInTheDocument();
  });

  it('falls back to reachability for a backend without health', async () => {
    devices.listNodes.mockResolvedValue([node('node-1')]);
    renderMatter('/matter/devices');
    expect(await screen.findByTestId('matter-reachability-reachable')).toBeInTheDocument();
  });

  it('explains the health on the device page, with the fault and a pending recovery', async () => {
    devices.getNode.mockResolvedValue(
      detail('node-1', {
        health: health({
          state: 'faulted',
          fault: { code: 'lock_jammed', at: null },
          recovering: { unobservedSince: '2026-12-01T11:00:00.000Z' },
          icd: { operatingMode: 'lit', idleModeDurationSec: 3600, checkInRegistered: true },
          reason: 'check_in_missed',
        }),
      }),
    );
    renderMatter('/matter/devices/node-1');
    const section = await screen.findByTestId('matter-health-section');
    expect(within(section).getByTestId('matter-health-faulted')).toHaveTextContent('Faulted');
    expect(within(section).getByTestId('matter-health-fault')).toHaveTextContent('The lock is jammed.');
    expect(within(section).getByTestId('matter-health-recovering')).toBeInTheDocument();
    expect(within(section).getByTestId('matter-health-icd')).toHaveTextContent('Long idle (LIT) · idle 3600 s');
    expect(within(section).getByTestId('matter-health-reason')).toHaveTextContent('Check-in missed');
  });

  it('marks a value that changed while nothing observed the device', async () => {
    devices.getNode.mockResolvedValue(detail('node-1', { endpoints: [endpoint(1)] }));
    devices.getEndpointState.mockResolvedValue({
      endpointRef: 'endpoint-1',
      capabilities: [],
      states: [stateEntry({ changedWhileUnobserved: { at: '2026-12-01T12:00:00.000Z' } })],
    });
    renderMatter('/matter/devices/node-1');
    expect(await screen.findByTestId('matter-state-unobserved')).toHaveTextContent('Changed while not observed');
  });

  it('counts devices by health on the Health tab and rates the overview', async () => {
    devices.listNodes.mockResolvedValue([
      node('node-1', { health: health() }),
      node('node-2', { health: health({ state: 'sleeping' }) }),
      node('node-3', { health: health({ state: 'sleeping' }) }),
    ]);
    renderMatter('/matter/health');
    expect(await screen.findByTestId('matter-health-device-counts')).toHaveTextContent('Reachable: 1 · Sleeping: 2');
    expect(screen.getByTestId('matter-health-devices')).toHaveAttribute('data-level', 'ok');
    expect(deviceHealthLevel({ reachable: 1, stale: 1 })).toBe('warning');
    expect(deviceHealthLevel({ reachable: 1, faulted: 1 })).toBe('danger');
    expect(deviceHealthLevel({})).toBe('unknown');
    // Without a sidecar connection every device is unknown: that is not "all fine".
    expect(deviceHealthLevel({ unknown: 3 })).toBe('unknown');
    expect(deviceHealthLevel({ detached: 1, unknown: 1 })).toBe('unknown');
  });

  it('counts live subscriptions and shows the last reconciliation trigger and result on the Health tab', async () => {
    devices.listNodes.mockResolvedValue([
      node('node-1', { health: health() }),
      node('node-2', { health: health({ state: 'stale', subscriptionActive: false }) }),
      node('node-3', { health: health({ state: 'unknown', subscriptionActive: null }) }),
    ]);
    devices.getReconciliation.mockResolvedValue({
      lastStartedAt: '2026-12-01T12:00:00.000Z',
      lastFinishedAt: '2026-12-01T12:00:01.000Z',
      lastResult: 'applied',
      lastSummary: {
        changeCount: 2,
        nodesListed: 2,
        triggers: ['node_restarted'],
        recovery: { snapshotValues: 4, eventsRecovered: 3, gaps: 1, pending: 0 },
      },
      lastTrigger: 'node_restarted',
      sidecarFabricId: '1',
      events: {},
    });
    renderMatter('/matter/health');
    expect(await screen.findByTestId('matter-health-subscription-counts')).toHaveTextContent(
      'Subscriptions: 1 active · 1 not active',
    );
    expect(await screen.findByTestId('matter-health-reconciliation-trigger')).toHaveTextContent(
      'Started after a device restart',
    );
    expect(screen.getByTestId('matter-health-reconciliation-result')).toHaveTextContent(
      '2 changes · values from the snapshot: 4 · events recovered: 3 · gaps: 1',
    );
  });
});

describe('Actuation History', () => {
  it('lists entries newest first with their origin and pages older ones on request', async () => {
    const user = userEvent.setup();
    devices.getNode.mockResolvedValue(detail('node-1'));
    devices.getNodeHistory.mockImplementation(async (_id: string, cursor?: string) =>
      cursor
        ? { status: 'ok', items: [entry('3', { details: { lockOperationType: 0 } })], nextCursor: null }
        : {
            status: 'ok',
            items: [
              entry('1'),
              entry('2', {
                action: 'matter.history_gap',
                origin: 'unknown',
                observation: 'recovered',
                details: { fromEventNumber: '41', toEventNumber: '44' },
              }),
            ],
            nextCursor: 'older',
          },
    );
    renderMatter('/matter/devices/node-1');
    const history = await screen.findByTestId('matter-history');
    await waitFor(() => expect(within(history).getAllByTestId('matter-history-entry')).toHaveLength(2));
    const [first, gap] = within(history).getAllByTestId('matter-history-entry');
    expect(first).toHaveTextContent('Unlocked');
    expect(within(first).getByTestId('matter-history-origin')).toHaveTextContent('Keypad');
    expect(gap).toHaveTextContent('Events 41–44 may have been missed');
    expect(within(gap).getByTestId('matter-history-recovered')).toBeInTheDocument();
    await user.click(within(history).getByTestId('matter-history-more'));
    await waitFor(() => expect(within(history).getAllByTestId('matter-history-entry')).toHaveLength(3));
    expect(devices.getNodeHistory).toHaveBeenLastCalledWith('node-1', 'older');
    expect(within(history).queryByTestId('matter-history-more')).not.toBeInTheDocument();
  });

  it('names lock alarms, operation errors and command outcomes instead of showing their codes', async () => {
    devices.getNode.mockResolvedValue(detail('node-1'));
    devices.getNodeHistory.mockResolvedValue({
      status: 'ok',
      items: [
        entry('1', { action: 'matter.lock_alarm', origin: 'device', details: { alarm: 0 } }),
        entry('2', { action: 'matter.lock_operation_failed', details: { lockOperationType: 1, operationError: 1 } }),
        entry('3', {
          action: 'matter.command_outcome',
          origin: 'attraccess_command',
          details: { outcome: 'uncertain' },
        }),
      ],
      nextCursor: null,
    });
    renderMatter('/matter/devices/node-1');
    const history = await screen.findByTestId('matter-history');
    await waitFor(() => expect(within(history).getAllByTestId('matter-history-entry')).toHaveLength(3));
    const [alarm, failed, outcome] = within(history).getAllByTestId('matter-history-entry');
    expect(alarm).toHaveTextContent('Lock alarm: Lock jammed');
    expect(failed).toHaveTextContent('Lock operation failed: Unlocked (invalid credential)');
    expect(outcome).toHaveTextContent('Attraccess command: outcome uncertain');
  });

  it('says the history is unavailable instead of showing an empty one', async () => {
    devices.getNode.mockResolvedValue(detail('node-1'));
    devices.getNodeHistory.mockRejectedValue(new Error('The audit log cannot be read right now.'));
    renderMatter('/matter/devices/node-1');
    expect(await screen.findByTestId('matter-history-error')).toHaveTextContent('The audit log cannot be read');
    expect(screen.queryByTestId('matter-history-empty')).not.toBeInTheDocument();
  });
});
