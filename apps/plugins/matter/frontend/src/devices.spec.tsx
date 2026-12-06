// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest';
import { act, cleanup, configure, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { HistoryEntryView } from './devices/api';
import { STATE_FRESHNESS_RECHECK_MS } from './devices/useEndpointState';
import { MatterApiError } from './matterApi';
import { detail, endpoint, endpointState, node, nodeList, stateEntry, status } from './test-utils/fixtures';
import { ALL_KEYS, renderMatter, signIn } from './test-utils/renderMatter';
import { LIVE_FALLBACK_POLL_MS } from './useMatterLive';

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

describe('the device list', () => {
  const nodes = nodeList(
    node('1', { nodeLabel: 'Workshop lamp' }),
    node('2'),
    node('3', { identity: { ...node('3').identity, productName: null } }),
  );

  it('lists the devices in the fabric by their own name, else product and node ID, else node ID', async () => {
    devices.listNodes.mockResolvedValue(nodes);
    renderMatter('/matter/devices');
    await screen.findByText('Workshop lamp');
    const names = screen.getAllByTestId('matter-node-name').map((name) => name.textContent);
    expect(names).toEqual(['Node 3', 'Plug (2)', 'Workshop lamp']);
  });

  it('shows vendor/product, software with hardware, parts and health, and no lifecycle anything', async () => {
    devices.listNodes.mockResolvedValue(nodeList(nodes.nodes[0]));
    renderMatter('/matter/devices');
    const card = await screen.findByTestId('matter-node');
    expect(within(card).getByText('Acme / Plug')).toBeInTheDocument();
    expect(within(card).getByTestId('matter-node-software')).toHaveTextContent('1.0.3');
    expect(within(card).getByTestId('matter-node-software')).toHaveTextContent('Hardware 2');
    expect(within(card).getByText('Parts')).toBeInTheDocument();
    expect(within(card).getByTestId('matter-health-reachable')).toHaveTextContent('Reachable');
    expect(
      within(card)
        .getAllByRole('button')
        .map((button) => button.textContent),
    ).toEqual(['Details']);
    expect(within(card).getByRole('button', { name: 'Details: Workshop lamp' })).toBeInTheDocument();
    expect(screen.queryByRole('switch')).not.toBeInTheDocument();
    expect(document.body.textContent).not.toMatch(/claim|archiv|reconcil|relink/i);
  });

  it('shows an empty state for an empty fabric', async () => {
    renderMatter('/matter/devices');
    expect(await screen.findByTestId('matter-devices-empty')).toHaveTextContent('No Matter devices in the fabric.');
  });

  it.each([
    ['sidecar_unavailable', 503, 'cannot be reached'],
    ['storage_unavailable', 503, 'no storage attached'],
    ['fabric_absent', 409, 'no Matter fabric yet'],
  ])('shows no stale data once the list fails with %s', async (code, httpStatus, text) => {
    devices.listNodes.mockResolvedValue(nodes);
    const { live } = renderMatter('/matter/devices');
    await screen.findByText('Workshop lamp');
    devices.listNodes.mockRejectedValue(unavailable(code, httpStatus));
    act(() => live.push('devices'));
    const error = await screen.findByTestId('matter-devices-error');
    expect(error).toHaveTextContent(text);
    expect(error).not.toHaveTextContent('Raw.');
    expect(screen.queryByTestId('matter-node')).not.toBeInTheDocument();
    expect(screen.queryByText('Workshop lamp')).not.toBeInTheDocument();
    // Not an empty fabric either: nothing is known.
    expect(screen.queryByTestId('matter-devices-empty')).not.toBeInTheDocument();
  });

  it('removes a device that left the fabric from the list', async () => {
    devices.listNodes.mockResolvedValue(nodes);
    const { live } = renderMatter('/matter/devices');
    await screen.findByText('Workshop lamp');
    devices.listNodes.mockResolvedValue(nodeList(nodes.nodes[1]));
    act(() => live.push('devices'));
    await waitFor(() => expect(screen.getAllByTestId('matter-node')).toHaveLength(1));
  });

  it('marks the list stale when the live topic is unavailable and polls it', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    const { live } = renderMatter('/matter/devices');
    await screen.findByTestId('matter-devices-empty');
    act(() => live.unavailable('devices'));
    expect(await screen.findByTestId('matter-devices-stale')).toHaveTextContent(/out of date/);
    const before = devices.listNodes.mock.calls.length;
    await act(async () => void (await vi.advanceTimersByTimeAsync(LIVE_FALLBACK_POLL_MS)));
    expect(devices.listNodes.mock.calls.length).toBeGreaterThan(before);
  });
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
    expect(screen.getByTestId('matter-device-name')).toHaveTextContent('Hub');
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

  it('offers a name field only where the device lets the name be written', async () => {
    renderMatter('/matter/devices/1');
    await screen.findByTestId('matter-endpoint-tree');
    expect(screen.getByTestId('matter-node-label-form')).toBeInTheDocument();
    expect(screen.getByTestId('matter-endpoint-3-label-form')).toBeInTheDocument();
    // Not writable: the name is shown, not edited.
    expect(screen.queryByTestId('matter-endpoint-1-label-form')).not.toBeInTheDocument();
  });

  it('offers no name field when the device name cannot be written, or without manage', async () => {
    devices.getNode.mockResolvedValue({ ...full, labelWritable: false });
    renderMatter('/matter/devices/1');
    await screen.findByTestId('matter-endpoint-tree');
    expect(screen.queryByTestId('matter-node-label-form')).not.toBeInTheDocument();
    cleanup();
    signIn('matter.devices.read');
    devices.getNode.mockResolvedValue(full);
    renderMatter('/matter/devices/1');
    await screen.findByTestId('matter-endpoint-tree');
    expect(screen.queryByTestId('matter-node-label-form')).not.toBeInTheDocument();
    expect(screen.queryByTestId('matter-endpoint-3-label-form')).not.toBeInTheDocument();
  });

  it('writes the NodeLabel of the device, validating the 32 byte limit, and reloads', async () => {
    const user = userEvent.setup();
    renderMatter('/matter/devices/1');
    const form = await screen.findByTestId('matter-node-label-form');
    const name = within(form).getByLabelText('Device name');
    const save = within(form).getByTestId('matter-node-label-save');
    expect(name).toHaveValue('Hub');
    expect(save).toBeDisabled();
    await user.clear(name);
    await user.type(name, 'x'.repeat(33));
    expect(within(form).getByTestId('matter-node-label-error')).toHaveTextContent('Too long: 33 of 32 bytes.');
    expect(save).toBeDisabled();
    // 17 umlauts are 17 characters but 34 bytes: a device refuses them.
    await user.clear(name);
    await user.type(name, 'ü'.repeat(17));
    expect(within(form).getByTestId('matter-node-label-error')).toHaveTextContent('Too long: 34 of 32 bytes.');
    expect(save).toBeDisabled();
    await user.clear(name);
    await user.type(name, '  Basement hub ');
    const reads = devices.getNode.mock.calls.length;
    await user.click(save);
    await waitFor(() => expect(devices.writeLabel).toHaveBeenCalledWith('1', 0, 'Basement hub'));
    await waitFor(() => expect(devices.getNode.mock.calls.length).toBeGreaterThan(reads));
    // The field shows what was written, without the spaces that were typed.
    expect(name).toHaveValue('Basement hub');
  });

  it('leads an address that is no node ID to the list', async () => {
    const { container } = renderMatter('/matter/devices/abc');
    expect(await screen.findByTestId('location')).toHaveTextContent('/matter/devices');
    expect(screen.getByTestId('location')).not.toHaveTextContent('abc');
    expect(devices.getNode).not.toHaveBeenCalled();
    expect(container).toBeTruthy();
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

  it.each([
    ['label_not_writable', 'has no name that can be written'],
    ['label_rejected', 'The device refused this name'],
    ['device_unreachable', 'the name was not changed'],
    ['timeout', 'Check its name before trying again'],
  ])('explains a refused rename (%s) and keeps the text', async (code, text) => {
    devices.writeLabel.mockRejectedValue(unavailable(code, 409));
    const user = userEvent.setup();
    renderMatter('/matter/devices/1');
    const form = await screen.findByTestId('matter-node-label-form');
    await user.type(within(form).getByLabelText('Device name'), '!');
    await user.click(within(form).getByTestId('matter-node-label-save'));
    expect(await screen.findByTestId('matter-node-label-error-message')).toHaveTextContent(text);
    expect(within(form).getByLabelText('Device name')).toHaveValue('Hub!');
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
    expect(await screen.findByTestId('matter-device-error')).toHaveTextContent('no storage attached');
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
    expect(await screen.findByText('This device is not in the fabric')).toBeInTheDocument();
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
