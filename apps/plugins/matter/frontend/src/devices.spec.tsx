// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest';
import { act, cleanup, configure, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { HistoryEntryView } from './devices/api';
import { STATE_FRESHNESS_RECHECK_MS } from './devices/useEndpointState';
import { MatterApiError } from './matterApi';
import { detail, endpoint, endpointState, nodeList, stateEntry, status } from './test-utils/fixtures';
import { ALL_KEYS, renderMatter, signIn } from './test-utils/renderMatter';

const api = vi.hoisted(() => ({ getSettings: vi.fn(), getStatus: vi.fn() }));
const devices = vi.hoisted(() => ({
  listNodes: vi.fn(),
  getNode: vi.fn(),
  getEndpointState: vi.fn(),
  getNodeHistory: vi.fn(),
  writeLabel: vi.fn(),
}));
vi.mock('./api', () => api);
vi.mock('./devices/api', async (original) => ({ ...(await original<typeof import('./devices/api')>()), ...devices }));
vi.mock('./fabric/api', () => ({ getFabricStatus: vi.fn().mockResolvedValue(null) }));

configure({ testIdAttribute: 'data-cy' });

const entry = (id: string, overrides: Partial<HistoryEntryView> = {}): HistoryEntryView => ({
  id,
  at: '2026-12-01T12:00:00.000Z',
  action: 'matter.node_commissioned',
  outcome: 'succeeded',
  category: 'security',
  origin: null,
  observation: null,
  deviceTimestamp: null,
  endpointId: null,
  details: { subjectLabel: 'Hub (Acme Plug, node 1)' },
  ...overrides,
});
const history = (...items: HistoryEntryView[]) => ({ status: 'ok' as const, items, nextCursor: null });
const unavailable = (code: string, httpStatus = 503) => new MatterApiError('Raw.', httpStatus, code);

beforeEach(() => {
  signIn(...ALL_KEYS);
  api.getStatus.mockResolvedValue(status());
  api.getSettings.mockResolvedValue(null);
  devices.listNodes.mockResolvedValue(nodeList());
  devices.getNode.mockResolvedValue(detail('1'));
  devices.getEndpointState.mockResolvedValue(endpointState());
  devices.getNodeHistory.mockResolvedValue(history());
  devices.writeLabel.mockResolvedValue({});
});

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
  vi.useRealTimers();
});

describe('the device page', () => {
  const bridged = endpoint(3, {
    parentEndpointId: 2,
    label: 'Hall lamp',
    labelWritable: true,
    deviceTypes: [
      { deviceTypeId: 0x0013, revision: 3 },
      { deviceTypeId: 0x010a, revision: 3 },
    ],
    bridged: {
      uniqueId: 'b-1',
      nodeLabel: 'Hall lamp',
      vendorName: 'Lumen',
      productName: 'Bulb',
      serialNumber: null,
      reachable: false,
    },
  });
  const full = detail('1', {
    nodeLabel: 'Hub',
    endpoints: [
      endpoint(0, { profile: 'generic', deviceTypes: [{ deviceTypeId: 0x0016, revision: 3 }] }),
      endpoint(1, { profile: 'lock', deviceTypes: [{ deviceTypeId: 0x000a, revision: 3 }], label: 'Front door' }),
      endpoint(2, { profile: 'bridge_aggregator', deviceTypes: [{ deviceTypeId: 0x000e, revision: 2 }] }),
      bridged,
    ],
  });

  beforeEach(() => {
    devices.getNode.mockResolvedValue(full);
  });

  it('shows identity and the parts by their own label, else type and number, without raw IDs', async () => {
    renderMatter('/matter/devices/1');
    const tree = await screen.findByTestId('matter-endpoint-tree');
    expect(screen.getByTestId('matter-identity')).toHaveTextContent('SN-1');
    expect(
      within(tree)
        .getAllByTestId('matter-endpoint-name')
        .map((title) => title.textContent),
    ).toEqual(['The device itself (part 0)', 'Front door', 'Bridge (part 2)', 'Hall lamp']);
    expect(
      within(tree)
        .getAllByTestId('matter-endpoint-type')
        .map((title) => title.textContent),
    ).toEqual(['Door lock (part 1)', 'Socket (part 3)']);
    expect(within(tree).getByTestId('matter-bridged-as')).toHaveTextContent('Bridged device: Lumen Bulb');
    expect(document.body.textContent).not.toMatch(/0x[0-9a-f]{4}|clusterId|attributeIds/i);
    expect(screen.queryByTestId('matter-flow-usage')).not.toBeInTheDocument();
  });

  it('offers a part name field only where the part lets the name be written', async () => {
    renderMatter('/matter/devices/1');
    await screen.findByTestId('matter-endpoint-tree');
    expect(screen.getByTestId('matter-endpoint-3-label-form')).toBeInTheDocument();
    // Not writable: the name is shown, not edited.
    expect(screen.queryByTestId('matter-endpoint-1-label-form')).not.toBeInTheDocument();
  });

  it('offers no part name field without manage', async () => {
    signIn('matter.devices.read');
    devices.getNode.mockResolvedValue(full);
    renderMatter('/matter/devices/1');
    await screen.findByTestId('matter-endpoint-tree');
    expect(screen.queryByTestId('matter-endpoint-3-label-form')).not.toBeInTheDocument();
  });

  it('leads an address that is no node ID to the list', async () => {
    renderMatter('/matter/devices/abc');
    expect(await screen.findByTestId('location')).toHaveTextContent('/devices?provider=matter');
    expect(screen.getByTestId('location')).not.toHaveTextContent('abc');
    expect(devices.getNode).not.toHaveBeenCalled();
  });

  it('edits the NodeLabel of a bridged part, showing a Fixed Label only as the placeholder', async () => {
    devices.getNode.mockResolvedValue({
      ...full,
      endpoints: full.endpoints.map((item) =>
        item.endpointId === 3
          ? { ...item, label: 'Relay 1', bridged: item.bridged && { ...item.bridged, nodeLabel: null } }
          : item,
      ),
    });
    const user = userEvent.setup();
    renderMatter('/matter/devices/1');
    const form = await screen.findByTestId('matter-endpoint-3-label-form');
    const field = within(form).getByLabelText('Part name');
    expect(field).toHaveValue('');
    expect(field).toHaveAttribute('placeholder', 'Relay 1');
    expect(within(form).getByTestId('matter-endpoint-3-label-save')).toBeDisabled();
    await user.type(field, 'Hall lamp');
    await user.click(within(form).getByTestId('matter-endpoint-3-label-save'));
    await waitFor(() => expect(devices.writeLabel).toHaveBeenCalledWith('1', 3, 'Hall lamp'));
  });

  it('writes the label of a bridged part, and an empty name clears it', async () => {
    const user = userEvent.setup();
    renderMatter('/matter/devices/1');
    const form = await screen.findByTestId('matter-endpoint-3-label-form');
    await user.clear(within(form).getByLabelText('Part name'));
    await user.click(within(form).getByTestId('matter-endpoint-3-label-save'));
    await waitFor(() => expect(devices.writeLabel).toHaveBeenCalledWith('1', 3, ''));
  });

  it('shows state entries with freshness, never a structured value as JSON, and re-reads a current one', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    devices.getEndpointState.mockResolvedValue(
      endpointState({
        states: [
          stateEntry(),
          stateEntry({ stateKey: 'onOff.attr16384' }),
          stateEntry({
            stateKey: 'levelControl.currentLevel',
            freshness: 'stale',
            reported: { value: { level: 3 }, observedAt: null, quality: null, source: null },
          }),
        ],
      }),
    );
    renderMatter('/matter/devices/1');
    await waitFor(() => expect(screen.getAllByTestId('matter-state-entry').length).toBeGreaterThan(0));
    const tree = screen.getByTestId('matter-endpoint-tree');
    expect(tree.textContent).not.toMatch(/attr16384|\{|"level"/);
    expect(within(tree).getAllByText('Structured value').length).toBeGreaterThan(0);
    expect(screen.getAllByTestId('matter-state-stale')[0]).toHaveTextContent('Stale');
    const calls = devices.getEndpointState.mock.calls.length;
    await act(async () => void (await vi.advanceTimersByTimeAsync(STATE_FRESHNESS_RECHECK_MS)));
    expect(devices.getEndpointState.mock.calls.length).toBeGreaterThan(calls);
  });

  it('subscribes to the state topic of every endpoint by node ID and endpoint number', async () => {
    const { live } = renderMatter('/matter/devices/1');
    await screen.findByTestId('matter-endpoint-tree');
    await waitFor(() =>
      expect([...live.active].map((subscription) => subscription.identifier)).toEqual(
        expect.arrayContaining(['1-0', '1-1', '1-3', '1']),
      ),
    );
    const reads = () => devices.getEndpointState.mock.calls.filter(([, endpointId]) => endpointId === 1).length;
    const before = reads();
    act(() => live.push('device-state', '1-1'));
    await waitFor(() => expect(reads()).toBe(before + 1));
  });

  it('keeps raw IDs in a collapsed Diagnostics section', async () => {
    const user = userEvent.setup();
    renderMatter('/matter/devices/1');
    await screen.findByTestId('matter-endpoint-tree');
    expect(screen.queryByTestId('matter-diagnostics-json')).not.toBeInTheDocument();
    await user.click(screen.getByTestId('matter-diagnostics-toggle'));
    const json = await screen.findByTestId('matter-diagnostics-json');
    expect(json).toHaveTextContent('"clusterId": "0x0006"');
    expect(json).toHaveTextContent('"deviceTypeId": "0x010A"');
    expect(json).toHaveTextContent('"nodeId": "1"');
  });

  it('drops the device once the sidecar cannot answer, and keeps only its history', async () => {
    devices.getNodeHistory.mockResolvedValue(history(entry('a')));
    const { live } = renderMatter('/matter/devices/1');
    await screen.findByTestId('matter-endpoint-tree');
    devices.getNode.mockRejectedValue(unavailable('storage_unavailable'));
    act(() => live.push('devices'));
    expect((await screen.findAllByTestId('matter-device-error'))[0]).toHaveTextContent('no storage attached');
    expect(screen.queryByTestId('matter-device-detail')).not.toBeInTheDocument();
    expect(screen.queryByText('SN-1')).not.toBeInTheDocument();
    expect(await screen.findByTestId('matter-history-entry')).toBeInTheDocument();
  });

  it('shows the history of a device that left the fabric, naming it', async () => {
    devices.getNode.mockRejectedValue(unavailable('not_found', 404));
    devices.getNodeHistory.mockResolvedValue(
      history(
        entry('b', { action: 'matter.node_removed_from_fabric' }),
        entry('a', {
          action: 'matter.node_label_changed',
          details: { subjectLabel: 'Hub (node 1)', nodeLabel: 'Hub', previousNodeLabel: 'Box' },
        }),
      ),
    );
    renderMatter('/matter/devices/1');
    expect((await screen.findAllByText('This device is not in the fabric'))[0]).toBeInTheDocument();
    const entries = await screen.findAllByTestId('matter-history-entry');
    expect(entries[0]).toHaveTextContent('Removed from the fabric');
    expect(entries[0]).toHaveTextContent('Hub (Acme Plug, node 1)');
    expect(entries[1]).toHaveTextContent('Renamed from Box to Hub');
    expect(devices.getNodeHistory).toHaveBeenCalledWith('1');
  });

  it('pages older history entries and says when the history cannot be read', async () => {
    devices.getNodeHistory.mockResolvedValueOnce({ status: 'ok', items: [entry('a')], nextCursor: 'c1' });
    devices.getNodeHistory.mockResolvedValueOnce(
      history(
        entry('z', {
          action: 'matter.node_removal_failed',
          outcome: 'failed',
          details: { mode: 'normal', reason: 'device_unreachable' },
        }),
      ),
    );
    const user = userEvent.setup();
    renderMatter('/matter/devices/1');
    await user.click(await screen.findByTestId('matter-history-more'));
    await waitFor(() => expect(screen.getAllByTestId('matter-history-entry')).toHaveLength(2));
    expect(devices.getNodeHistory).toHaveBeenLastCalledWith('1', 'c1');
    expect(screen.getAllByTestId('matter-history-entry')[1]).toHaveTextContent('Removal failed: device not reachable');
    cleanup();
    devices.getNodeHistory.mockRejectedValue(new Error('The audit log cannot be read right now.'));
    renderMatter('/matter/devices/1');
    expect(await screen.findByTestId('matter-history-error')).toHaveTextContent('audit log');
    expect(screen.queryByTestId('matter-history-empty')).not.toBeInTheDocument();
  });
});
