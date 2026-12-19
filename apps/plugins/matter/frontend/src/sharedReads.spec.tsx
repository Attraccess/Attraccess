// @vitest-environment jsdom
// The plugin's reads share the host's query cache (ATT-1379): components showing the same data send one request, one
// live signal sends at most one request per read, and nothing is requested in a hidden tab or without the permission.
import '@testing-library/jest-dom/vitest';
import { focusManager } from '@tanstack/react-query';
import { act, cleanup, configure, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { FABRIC_POLL_MS } from './fabric/useFabricStatus';
import { setMatterAuthData } from './permissions';
import { LIVE_FALLBACK_POLL_MS } from './useMatterLive';
import { STATUS_POLL_MS } from './useMatterPage';
import { detail, emptyFabric, endpointState, fabricStatus, nodeList, status } from './test-utils/fixtures';
import { ALL_KEYS, renderMatter, signIn } from './test-utils/renderMatter';

const api = vi.hoisted(() => ({ getSettings: vi.fn(), getStatus: vi.fn() }));
const devices = vi.hoisted(() => ({
  listNodes: vi.fn(),
  getNode: vi.fn(),
  getOverview: vi.fn(),
  getEndpointState: vi.fn(),
  getNodeHistory: vi.fn(),
}));
const fabric = vi.hoisted(() => ({ getFabricStatus: vi.fn() }));
const readiness = vi.hoisted(() => ({ getCommissioningReadiness: vi.fn() }));
vi.mock('./api', () => api);
vi.mock('./devices/api', async (original) => ({ ...(await original<typeof import('./devices/api')>()), ...devices }));
vi.mock('./fabric/api', () => fabric);
vi.mock('./fabric-setup/api', () => readiness);

configure({ testIdAttribute: 'data-cy' });

const NO_COMMISSION = ['matter.devices.read', 'matter.devices.manage'];
const everyRead = () => [
  api.getStatus,
  api.getSettings,
  devices.listNodes,
  devices.getNode,
  devices.getOverview,
  devices.getEndpointState,
  devices.getNodeHistory,
  fabric.getFabricStatus,
  readiness.getCommissioningReadiness,
];
const requests = () => everyRead().reduce((sum, read) => sum + read.mock.calls.length, 0);

beforeEach(() => {
  signIn(...ALL_KEYS);
  api.getStatus.mockResolvedValue(status());
  api.getSettings.mockResolvedValue(null);
  devices.listNodes.mockResolvedValue(nodeList());
  devices.getNode.mockResolvedValue(detail('1'));
  devices.getOverview.mockResolvedValue({ batteries: [], alarms: [] });
  devices.getEndpointState.mockResolvedValue(endpointState());
  devices.getNodeHistory.mockResolvedValue({ status: 'ok', items: [], nextCursor: null });
  fabric.getFabricStatus.mockResolvedValue(fabricStatus());
  readiness.getCommissioningReadiness.mockResolvedValue({ state: 'ready', storage: 'ok' });
});

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
  vi.useRealTimers();
  focusManager.setFocused(undefined);
});

describe('shared reads', () => {
  it('reads a device once for the gate and the history tab of its page', async () => {
    renderMatter('/matter/devices/1');
    await waitFor(() => expect(devices.getNodeHistory).toHaveBeenCalled());
    await act(async () => undefined);
    expect(devices.getNode).toHaveBeenCalledTimes(1);
  });

  it('reads the fabric status once per poll for the Health tab and a reader without commission permission', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    signIn(...NO_COMMISSION);
    renderMatter('/settings?matterTab=health');
    await waitFor(() => expect(screen.getByTestId('matter-health-fabric')).toHaveAttribute('data-level', 'ok'));
    expect(fabric.getFabricStatus).toHaveBeenCalledTimes(1);
    expect(devices.listNodes).toHaveBeenCalledTimes(1);
    await act(async () => void (await vi.advanceTimersByTimeAsync(FABRIC_POLL_MS + 100)));
    expect(fabric.getFabricStatus).toHaveBeenCalledTimes(2);
  });

  it('sends one request per read for one signal, however many components follow the topic', async () => {
    const page = renderMatter('/matter/devices/1');
    await waitFor(() => expect(devices.getNodeHistory).toHaveBeenCalled());
    await act(async () => undefined);
    const before = devices.getNode.mock.calls.length;
    act(() => page.live.push('devices'));
    await waitFor(() => expect(devices.getNode).toHaveBeenCalledTimes(before + 1));
    await act(async () => undefined);
    expect(devices.getNode).toHaveBeenCalledTimes(before + 1);
  });

  it('sends no request for a user without matter.devices.read', async () => {
    signIn('matter.devices.commission');
    renderMatter('/matter/devices/1');
    await act(async () => undefined);
    expect(screen.getByTestId('host-device-page')).toBeInTheDocument();
    expect(requests()).toBe(0);
  });

  it('sends nothing before the host has pushed the auth state', async () => {
    act(() => setMatterAuthData(null));
    renderMatter('/matter/devices/1');
    renderMatter('/settings?matterTab=infrastructure');
    await act(async () => undefined);
    expect(requests()).toBe(0);
    signIn(...ALL_KEYS);
    await waitFor(() => expect(api.getStatus).toHaveBeenCalled());
  });

  it('sends no request while the browser tab is hidden, and one read per polled query when it is visible again', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    signIn(...NO_COMMISSION);
    renderMatter('/settings?matterTab=infrastructure');
    await waitFor(() => expect(fabric.getFabricStatus).toHaveBeenCalled());
    await act(async () => void (await vi.advanceTimersByTimeAsync(100)));
    act(() => focusManager.setFocused(false));
    const hidden = { status: api.getStatus.mock.calls.length, fabric: fabric.getFabricStatus.mock.calls.length };
    const settings = api.getSettings.mock.calls.length;
    await act(async () => void (await vi.advanceTimersByTimeAsync(Math.max(FABRIC_POLL_MS, STATUS_POLL_MS) * 3)));
    expect(api.getStatus).toHaveBeenCalledTimes(hidden.status);
    expect(api.getSettings).toHaveBeenCalledTimes(settings);
    expect(fabric.getFabricStatus).toHaveBeenCalledTimes(hidden.fabric);
    act(() => focusManager.setFocused(true));
    await waitFor(() => expect(fabric.getFabricStatus).toHaveBeenCalledTimes(hidden.fabric + 1));
    expect(api.getStatus).toHaveBeenCalledTimes(hidden.status + 1);
    expect(api.getSettings).toHaveBeenCalledTimes(settings + 1);
  });

  for (const [who, keys] of [
    ['a commissioner', ALL_KEYS],
    ['a manager without commission permission', NO_COMMISSION],
  ] as const) {
    it(`reads the fabric status once per poll on the Network tab, for ${who}`, async () => {
      vi.useFakeTimers({ shouldAdvanceTime: true });
      signIn(...keys);
      renderMatter('/settings?matterTab=network');
      await waitFor(() => expect(screen.getByTestId('matter-fabric-status')).toBeInTheDocument());
      await act(async () => void (await vi.advanceTimersByTimeAsync(100)));
      expect(fabric.getFabricStatus).toHaveBeenCalledTimes(1);
      await act(async () => void (await vi.advanceTimersByTimeAsync(FABRIC_POLL_MS * 3)));
      expect(fabric.getFabricStatus).toHaveBeenCalledTimes(4);
      expect(readiness.getCommissioningReadiness).not.toHaveBeenCalled();
    });
  }

  it('shows the fresh fabric status at once when the Network tab is opened again, not the cached one', async () => {
    fabric.getFabricStatus.mockResolvedValue(emptyFabric());
    const first = renderMatter('/settings?matterTab=network');
    expect(await screen.findByTestId('matter-fabric-empty')).toBeInTheDocument();
    first.unmount();

    fabric.getFabricStatus.mockResolvedValue(fabricStatus());
    renderMatter('/settings?matterTab=network', { queryClient: first.queryClient });
    await waitFor(() => expect(fabric.getFabricStatus).toHaveBeenCalledTimes(2));
    await waitFor(() => expect(screen.queryByTestId('matter-fabric-empty')).not.toBeInTheDocument());
    expect(screen.getByTestId('matter-fabric-status')).toBeInTheDocument();
  });

  it('flags a device as possibly out of date while its topic is unavailable, and polls it until a signal', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    const page = renderMatter('/matter/devices/1');
    await waitFor(() => expect(devices.getNodeHistory).toHaveBeenCalled());
    await act(async () => void (await vi.advanceTimersByTimeAsync(100)));
    const reads = devices.getNode.mock.calls.length;
    act(() => page.live.unavailable('devices'));
    expect((await screen.findAllByTestId('matter-device-stale')).length).toBeGreaterThan(0);
    await act(async () => void (await vi.advanceTimersByTimeAsync(LIVE_FALLBACK_POLL_MS)));
    expect(devices.getNode).toHaveBeenCalledTimes(reads + 1);

    act(() => page.live.push('devices'));
    await waitFor(() => expect(screen.queryAllByTestId('matter-device-stale')).toHaveLength(0));
    await waitFor(() => expect(devices.getNode).toHaveBeenCalledTimes(reads + 2));
    await act(async () => void (await vi.advanceTimersByTimeAsync(LIVE_FALLBACK_POLL_MS * 2)));
    expect(devices.getNode).toHaveBeenCalledTimes(reads + 2);
  });

  it('drops the older history pages it loaded when the newest page changes', async () => {
    const entry = (id: string) => ({
      id,
      at: '2026-01-01T00:00:00.000Z',
      action: 'matter.onoff',
      origin: 'device',
      observation: 'reported',
      details: {},
    });
    devices.getNodeHistory.mockImplementation(async (_id: string, cursor?: string) =>
      cursor
        ? { status: 'ok', items: [entry('3')], nextCursor: null }
        : { status: 'ok', items: [entry('1'), entry('2')], nextCursor: 'older' },
    );
    const page = renderMatter('/matter/devices/1');
    const history = await screen.findByTestId('matter-history');
    await waitFor(() => expect(within(history).getAllByTestId('matter-history-entry')).toHaveLength(2));
    await userEvent.setup().click(within(history).getByTestId('matter-history-more'));
    await waitFor(() => expect(within(history).getAllByTestId('matter-history-entry')).toHaveLength(3));

    devices.getNodeHistory.mockImplementation(async () => ({ status: 'ok', items: [entry('0')], nextCursor: 'older' }));
    act(() => page.live.push('device-health', '1'));
    await waitFor(() => expect(within(history).getAllByTestId('matter-history-entry')).toHaveLength(1));
    expect(within(history).getByTestId('matter-history-more')).toBeInTheDocument();
  });
});
