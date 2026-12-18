// @vitest-environment jsdom
// The plugin's reads share the host's query cache (ATT-1379): components showing the same data send one request, one
// live signal sends at most one request per read, and nothing is requested in a hidden tab or without the permission.
import '@testing-library/jest-dom/vitest';
import { focusManager } from '@tanstack/react-query';
import { act, cleanup, configure, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { FABRIC_POLL_MS } from './fabric/useFabricStatus';
import { setMatterAuthData } from './permissions';
import { STATUS_POLL_MS } from './useMatterPage';
import { detail, endpointState, fabricStatus, nodeList, status } from './test-utils/fixtures';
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

const READ_ONLY = ['matter.devices.read', 'matter.devices.manage'];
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
    signIn(...READ_ONLY);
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
    const before = { node: devices.getNode.mock.calls.length, overview: devices.getOverview.mock.calls.length };
    act(() => page.live.push('devices'));
    await waitFor(() => expect(devices.getNode).toHaveBeenCalledTimes(before.node + 1));
    await act(async () => undefined);
    expect(devices.getNode).toHaveBeenCalledTimes(before.node + 1);
    expect(devices.getOverview.mock.calls.length).toBeLessThanOrEqual(before.overview + 1);
  });

  it('sends no request for a user without matter.devices.read', async () => {
    signIn('matter.devices.commission');
    renderMatter('/matter/devices/1');
    await act(async () => undefined);
    expect(devices.getNode).not.toHaveBeenCalled();
    expect(devices.getNodeHistory).not.toHaveBeenCalled();
    expect(devices.getEndpointState).not.toHaveBeenCalled();
    expect(fabric.getFabricStatus).not.toHaveBeenCalled();
    expect(api.getStatus).not.toHaveBeenCalled();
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
    signIn(...READ_ONLY);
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
});
