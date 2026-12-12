import {
  RESOURCE_OVERVIEW_SLOT,
  type AttraccessFrontendPluginAuthData,
  type ResourceOverviewContribution,
  type ResourceSectionState,
} from '@attraccess/plugins-frontend-sdk';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { cleanup, render, renderHook, screen, waitFor } from '@testing-library/react';
import type { PropsWithChildren } from 'react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import type { ShellyResourceDevice, ShellyResourceDevices } from '../../../resource-devices-types';
import ShellyPlugin from '../plugin';
import { ResourceDevices } from './ResourceDevices';
import { useResourceDevicesSection } from './useResourceDevicesSection';

const flow = { nodeId: 'n1', flowId: 6, flowName: 'Main', href: '/resources/4/flows/6?node=n1' };
const device = (extra: Partial<ShellyResourceDevice> = {}): ShellyResourceDevice => ({
  deviceId: 7,
  name: 'Saw',
  model: 'SNSW-001P16EU',
  generation: 2,
  ipAddress: '192.0.2.7',
  authState: 'none',
  adminPasswordState: 'missing',
  reachability: 'online',
  probeError: null,
  checkedAt: '2030-01-15T09:00:00.000Z',
  flows: [flow],
  ...extra,
});
const devices = (extra: Partial<ShellyResourceDevices> = {}): ShellyResourceDevices => ({
  resourceId: 4,
  devices: [device()],
  missing: [],
  ...extra,
});

let client: QueryClient;
let allowed: boolean;
const access = { subscribe: () => () => undefined, getSnapshot: () => allowed };

beforeEach(() => {
  client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  allowed = true;
});
afterEach(() => {
  cleanup();
  client.clear();
  vi.unstubAllGlobals();
});

const respond = (body: unknown) =>
  vi.stubGlobal(
    'fetch',
    vi.fn(async () => new Response(JSON.stringify(body))),
  );
const wrapper = ({ children }: PropsWithChildren) => (
  <QueryClientProvider client={client}>{children}</QueryClientProvider>
);
const mount = () => renderHook(() => useResourceDevicesSection(4, access), { wrapper });
async function section(body: ShellyResourceDevices): Promise<ResourceSectionState> {
  respond(body);
  const { result } = mount();
  await waitFor(() => expect(result.current.isLoading).toBeFalsy());
  return result.current;
}

it('reports devices that answer as online with a link to the Shelly page', async () => {
  expect(await section(devices())).toEqual({
    summary: { value: 'Online', hint: 'Saw' },
    attention: [],
    link: { label: 'Open Shelly devices', href: '/shelly' },
  });
  expect(fetch).toHaveBeenCalledWith(expect.stringContaining('/api/shelly/resources/4/devices'), expect.anything());
});

it('puts an offline device first, in red, with its address, linking to the device on the Shelly page', async () => {
  const state = await section(
    devices({
      devices: [
        device({ reachability: 'offline', probeError: 'probe of http://192.0.2.7/shelly failed: timeout' }),
        device({ deviceId: 8, name: 'Lathe 2', authState: 'required', adminPasswordState: 'rejected' }),
      ],
    }),
  );
  expect(state.summary).toEqual({ value: '1 of 2 offline', hint: 'Saw, Lathe 2', tone: 'danger', count: 2 });
  expect(state.attention).toEqual([
    {
      id: 'offline-7',
      severity: 'danger',
      title: 'Saw not reachable',
      // Not the probe's English error text.
      detail: 'No answer from 192.0.2.7.',
      action: { label: 'Open Shelly devices', href: '/shelly?devices.q=Saw' },
    },
    expect.objectContaining({
      id: 'password-8',
      severity: 'warning',
      title: 'Admin password of Lathe 2 rejected',
      detail:
        'The device refused the stored admin password. The flows cannot switch, read or observe it until the current password is stored.',
      action: { label: 'Open Shelly devices', href: '/shelly?devices.q=Lathe%202' },
    }),
  ]);
});

it('warns about a missing password and a deleted device, linking to the flow', async () => {
  const state = await section(
    devices({
      devices: [device({ authState: 'required', adminPasswordState: 'missing' })],
      missing: [{ deviceId: 12, flows: [flow, { ...flow, nodeId: 'n2', flowName: null, flowId: 9 }] }],
    }),
  );
  expect(state.summary).toEqual({ value: '2 problems', hint: 'Saw', tone: 'warning', count: 2 });
  expect(state.attention?.map((item) => [item.id, item.title, item.action?.href])).toEqual([
    ['password-7', 'Admin password of Saw missing', '/shelly?devices.q=Saw'],
    ['missing-12', 'A flow uses a deleted Shelly device', flow.href],
  ]);
  expect(state.attention?.[0].detail).toBe(
    'The flows cannot switch, read or observe the device until its admin password is stored.',
  );
  expect(state.attention?.[1].detail).toBe('Device #12 is used by Flow "Main", Flow #9.');
});

it('names a flow once when several of its nodes use the device', async () => {
  const twice = [flow, { ...flow, nodeId: 'n3', href: '/resources/4/flows/6?node=n3' }];
  const state = await section(devices({ devices: [], missing: [{ deviceId: 12, flows: twice }] }));
  expect(state.attention?.[0].detail).toBe('Device #12 is used by Flow "Main".');

  client.clear();
  respond(devices({ devices: [device({ flows: twice })] }));
  render(<ResourceDevices resourceId={4} access={access} />, { wrapper });
  expect(await screen.findByText('Saw')).toBeTruthy();
  expect(screen.getAllByRole('link', { name: 'Flow "Main"' })).toHaveLength(1);
});

it('hides the tile and stops polling once the server refuses the viewer', async () => {
  vi.useFakeTimers({ shouldAdvanceTime: true });
  try {
    respond(devices());
    const { result } = mount();
    await waitFor(() => expect(result.current.summary?.value).toBe('Online'));
    vi.mocked(fetch).mockResolvedValue(new Response(JSON.stringify({ message: 'Forbidden' }), { status: 403 }));
    await vi.advanceTimersByTimeAsync(30_000);
    await waitFor(() => expect(result.current).toEqual({ isEmpty: true }));
    const calls = vi.mocked(fetch).mock.calls.length;
    await vi.advanceTimersByTimeAsync(90_000);
    expect(fetch).toHaveBeenCalledTimes(calls);
  } finally {
    vi.useRealTimers();
  }
});

it('names the device count when there are many', async () => {
  const many = [1, 2, 3, 4].map((id) => device({ deviceId: id, name: `S${id}` }));
  expect((await section(devices({ devices: many }))).summary?.hint).toBe('4 devices');
});

it('stops claiming online when polling fails', async () => {
  respond(devices());
  const { result } = mount();
  await waitFor(() => expect(result.current.summary?.value).toBe('Online'));
  vi.mocked(fetch).mockRejectedValue(new Error('Unavailable'));
  await client.refetchQueries();
  await waitFor(() => expect(result.current.summary?.value).toBe('Status unknown'));
});

it('is empty without Shelly use, after a failed lookup and without permission', async () => {
  expect(await section(devices({ devices: [] }))).toEqual({ isEmpty: true });
  client.clear();
  vi.stubGlobal(
    'fetch',
    vi.fn(async () => {
      throw new Error('Unavailable');
    }),
  );
  const failed = mount();
  await waitFor(() => expect(failed.result.current).toEqual({ isEmpty: true }));
  allowed = false;
  vi.mocked(fetch).mockClear();
  client.clear();
  expect(mount().result.current).toEqual({ isEmpty: true });
  expect(fetch).not.toHaveBeenCalled();
});

it('keeps polling every 30 s after a failed first lookup, so an offline device still shows up', async () => {
  vi.useFakeTimers({ shouldAdvanceTime: true });
  try {
    // The fake clock also moves with real time here, so each call's time is recorded rather than counted at 29 999 ms.
    const calledAt: number[] = [];
    const record = () => calledAt.push(Date.now());
    vi.stubGlobal(
      'fetch',
      vi.fn().mockImplementationOnce(async () => {
        record();
        throw new Error('Unavailable');
      }),
    );
    const { result } = mount();
    await waitFor(() => expect(result.current).toEqual({ isEmpty: true }));
    vi.mocked(fetch).mockImplementation(async () => {
      record();
      return new Response(JSON.stringify(devices({ devices: [device({ reachability: 'offline' })] })));
    });
    await vi.advanceTimersByTimeAsync(30_000);
    await waitFor(() => expect(result.current.summary?.value).toBe('1 of 1 offline'));
    expect(calledAt).toHaveLength(2);
    // No refetch at 29 999 ms: the second lookup comes a full poll interval after the first.
    expect(calledAt[1] - calledAt[0]).toBeGreaterThanOrEqual(30_000);
  } finally {
    vi.useRealTimers();
  }
});

it('does not poll a resource whose flows use no Shelly', async () => {
  vi.useFakeTimers({ shouldAdvanceTime: true });
  try {
    await section(devices({ devices: [] }));
    await vi.advanceTimersByTimeAsync(60_000);
    expect(fetch).toHaveBeenCalledTimes(1);
  } finally {
    vi.useRealTimers();
  }
});

it('lists every device with its state and flows in the drawer', async () => {
  respond(devices({ missing: [{ deviceId: 12, flows: [flow] }] }));
  render(<ResourceDevices resourceId={4} access={access} />, { wrapper });
  const link = await screen.findByRole('link', { name: 'Saw: Open on the Shelly page' });
  expect(link.getAttribute('href')).toBe('/shelly?devices.q=Saw');
  expect(screen.getByText('Online')).toBeTruthy();
  expect(screen.getByText(/^Last checked: .*2030/)).toBeTruthy();
  expect(screen.getByText('Deleted device #12')).toBeTruthy();
  expect(screen.getAllByRole('link', { name: 'Flow "Main"' })).toHaveLength(2);
});

function contributionOf(plugin: ShellyPlugin): ResourceOverviewContribution {
  const [contribution] = plugin.getSlotContributions?.() ?? [];
  return contribution as ResourceOverviewContribution;
}

const signedIn = (effectivePermissions: string[]) =>
  ({ authToken: 'token', user: { id: 1 }, effectivePermissions }) as unknown as AttraccessFrontendPluginAuthData;

it('contributes a manager section to the resource overview', () => {
  const contribution = contributionOf(new ShellyPlugin());
  expect(contribution).toMatchObject({
    slotId: RESOURCE_OVERVIEW_SLOT,
    key: 'shelly-resource-devices',
    zone: 'manage',
    audience: 'managers',
    title: 'Shelly devices',
  });
  expect(contribution.icon).toBeTruthy();
  expect(typeof contribution.render).toBe('function');
});

it('reads the devices only for a user who may update resources', async () => {
  const plugin = new ShellyPlugin();
  const contribution = contributionOf(plugin);
  respond(devices());

  plugin.onApiAuthStateChange(signedIn(['resources.read']));
  const denied = renderHook(() => contribution.useSection?.({ resourceId: 4 }), { wrapper });
  expect(denied.result.current).toEqual({ isEmpty: true });
  expect(fetch).not.toHaveBeenCalled();
  denied.unmount();

  plugin.onApiAuthStateChange(signedIn(['resources.update']));
  const allowedSection = renderHook(() => contribution.useSection?.({ resourceId: 4 }), { wrapper });
  await waitFor(() => expect(allowedSection.result.current?.summary?.value).toBe('Online'));
  expect(fetch).toHaveBeenCalledWith(expect.stringContaining('/api/shelly/resources/4/devices'), expect.anything());
});
