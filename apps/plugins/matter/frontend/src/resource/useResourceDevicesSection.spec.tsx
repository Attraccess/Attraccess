import type { ResourceSectionState } from '@attraccess/plugins-frontend-sdk';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, cleanup, render, renderHook, screen, waitFor } from '@testing-library/react';
import type { PropsWithChildren } from 'react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import type { MatterResourceDevice, MatterResourceDevices } from '../../../shared/resource-devices';
import MatterPlugin from '../plugin';
import { setMatterAuthData } from '../permissions';
import { ResourceDevices } from './ResourceDevices';
import { useResourceDevicesSection } from './useResourceDevicesSection';

const flow = { flowNodeId: 'n1', flowId: 6, flowName: 'Main', href: '/resources/4/flows/6?node=n1' };
const device = (extra: Partial<MatterResourceDevice> = {}): MatterResourceDevice => ({
  nodeId: '5',
  name: 'Front door',
  productName: 'Lock',
  vendorName: 'Acme',
  health: { state: 'reachable', since: null, lastContactAt: '2030-01-15T09:00:00.000Z', fault: null },
  batteries: [],
  endpointIds: [1],
  flows: [flow],
  ...extra,
});
const health = (
  state: MatterResourceDevice['health']['state'],
  extra: Partial<MatterResourceDevice['health']> = {},
) => ({
  state,
  since: null,
  lastContactAt: '2030-01-15T09:00:00.000Z',
  fault: null,
  ...extra,
});
const devices = (extra: Partial<MatterResourceDevices> = {}): MatterResourceDevices => ({
  resourceId: 4,
  sidecarAvailable: true,
  devices: [device()],
  missing: [],
  ...extra,
});

let client: QueryClient;
const signIn = (...effectivePermissions: string[]) =>
  act(() => setMatterAuthData({ authToken: '', user: {} as never, effectivePermissions }));

beforeEach(() => {
  client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  signIn('matter.devices.read', 'resources.update');
});
afterEach(() => {
  cleanup();
  client.clear();
  vi.unstubAllGlobals();
  setMatterAuthData(null);
});

const respond = (body: unknown) =>
  vi.stubGlobal(
    'fetch',
    vi.fn(async () => new Response(JSON.stringify(body))),
  );
const wrapper = ({ children }: PropsWithChildren) => (
  <QueryClientProvider client={client}>{children}</QueryClientProvider>
);
const mount = () => renderHook(() => useResourceDevicesSection(4), { wrapper });
async function section(body: MatterResourceDevices): Promise<ResourceSectionState> {
  respond(body);
  const { result } = mount();
  await waitFor(() => expect(result.current.isLoading).toBeFalsy());
  return result.current;
}

it('reports reachable and sleeping devices as online, with a link to the devices tab', async () => {
  const state = await section(
    devices({ devices: [device(), device({ nodeId: '6', name: 'Sensor', health: health('sleeping') })] }),
  );
  expect(state).toEqual({
    summary: { value: 'Online', hint: 'Front door, Sensor' },
    attention: [],
    link: { label: 'Open Matter devices', href: '/matter/devices' },
  });
  expect(fetch).toHaveBeenCalledWith(expect.stringContaining('/api/matter/resources/4/devices'), expect.anything());
});

it('puts unreachable and faulted devices first, in red, with links to the device page', async () => {
  const state = await section(
    devices({
      devices: [
        device({ nodeId: '7', name: 'Plug', health: health('stale') }),
        device({ health: health('unreachable') }),
        device({ nodeId: '9', name: 'Lock', health: health('faulted', { fault: { code: 'lock_jammed' } }) }),
      ],
    }),
  );
  expect(state.summary).toEqual({ value: '2 of 3 offline', hint: 'Plug, Front door, Lock', tone: 'danger', count: 3 });
  expect(state.attention?.map((item) => [item.id, item.severity, item.title, item.action?.href])).toEqual([
    ['unreachable-5', 'danger', 'Front door not reachable', '/matter/devices/5'],
    ['faulted-9', 'danger', 'Lock reports a fault', '/matter/devices/9'],
    ['stale-7', 'warning', 'Plug has not reported in time', '/matter/devices/7'],
  ]);
  expect(state.attention?.[0].detail).toMatch(/^Last sign of life: /);
  expect(state.attention?.[1].detail).toBe('The lock is jammed.');
});

it('explains a fault like the device page, and names a fault it does not know by its code', async () => {
  const state = await section(
    devices({
      devices: [
        device({ health: health('faulted', { fault: { code: 'door_jammed' } }) }),
        device({ nodeId: '9', name: 'Lock', health: health('faulted', { fault: { code: 'vendor_42' } }) }),
      ],
    }),
  );
  expect(state.attention?.map((item) => item.detail)).toEqual(['The door is jammed.', 'vendor_42']);
});

it('links straight to the device when the resource uses only one', async () => {
  const state = await section(devices());
  expect(state.link).toEqual({ label: 'Open device', href: '/matter/devices/5' });
});

it('warns about a battery and a device no longer in the fabric', async () => {
  const state = await section(
    devices({
      devices: [
        device({
          batteries: [
            { endpointId: 2, name: 'Front door', percent: 5, chargeLevel: 'critical', attention: true },
            { endpointId: 3, name: 'Keypad', percent: null, chargeLevel: 'warning', attention: true },
            { endpointId: 4, name: 'Fine', percent: 90, chargeLevel: 'ok', attention: false },
          ],
        }),
      ],
      missing: [{ nodeId: '99', flows: [flow] }],
    }),
  );
  expect(state.summary).toEqual({ value: '3 problems', hint: 'Front door', tone: 'warning', count: 3 });
  expect(state.attention?.map((item) => [item.title, item.detail, item.action?.href])).toEqual([
    ['Battery of Front door needs attention', 'Charge: 5%', '/matter/devices/5'],
    ['Battery of Keypad needs attention', 'Charge level: Low', '/matter/devices/5'],
    [
      'A flow uses a Matter device that is no longer in the fabric',
      'Matter node 99 is used by Flow "Main".',
      flow.href,
    ],
  ]);
});

it('names a flow once when several of its nodes use the device', async () => {
  const twice = [flow, { ...flow, flowNodeId: 'n3', href: '/resources/4/flows/6?node=n3' }];
  const state = await section(devices({ devices: [], missing: [{ nodeId: '99', flows: twice }] }));
  expect(state.attention?.[0].detail).toBe('Matter node 99 is used by Flow "Main".');

  client.clear();
  respond(devices({ devices: [device({ flows: twice })] }));
  render(<ResourceDevices resourceId={4} />, { wrapper });
  expect(await screen.findByRole('link', { name: 'Front door' })).toBeTruthy();
  expect(screen.getAllByRole('link', { name: 'Flow "Main"' })).toHaveLength(1);
});

it('hides the tile and stops polling once the server refuses the viewer', async () => {
  vi.useFakeTimers({ shouldAdvanceTime: true });
  try {
    respond(devices());
    const { result } = mount();
    await waitFor(() => expect(result.current.summary?.value).toBe('Online'));
    vi.mocked(fetch).mockResolvedValue(new Response(JSON.stringify({ message: 'Forbidden' }), { status: 403 }));
    await vi.advanceTimersByTimeAsync(10_000);
    await waitFor(() => expect(result.current).toEqual({ isEmpty: true }));
    const calls = vi.mocked(fetch).mock.calls.length;
    await vi.advanceTimersByTimeAsync(30_000);
    expect(fetch).toHaveBeenCalledTimes(calls);
  } finally {
    vi.useRealTimers();
  }
});

it('does not claim online while the sidecar cannot say', async () => {
  const state = await section(
    devices({ sidecarAvailable: false, devices: [device({ health: health('unknown', { lastContactAt: null }) })] }),
  );
  expect(state.summary).toEqual({ value: 'Status unknown', hint: 'Front door' });
  expect(state.attention).toEqual([]);
});

it('stops claiming online when polling fails', async () => {
  respond(devices());
  const { result } = mount();
  await waitFor(() => expect(result.current.summary?.value).toBe('Online'));
  vi.mocked(fetch).mockRejectedValue(new Error('Unavailable'));
  await client.refetchQueries();
  await waitFor(() => expect(result.current.summary?.value).toBe('Status unknown'));
});

it('is empty without Matter use, after a failed lookup and without both keys', async () => {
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
  vi.mocked(fetch).mockClear();
  for (const keys of [['resources.update'], ['matter.devices.read']]) {
    signIn(...keys);
    client.clear();
    expect(mount().result.current).toEqual({ isEmpty: true });
  }
  expect(fetch).not.toHaveBeenCalled();
});

it('polls every 10 s, also after a failed first lookup', async () => {
  vi.useFakeTimers({ shouldAdvanceTime: true });
  try {
    let failedAt = 0;
    vi.stubGlobal(
      'fetch',
      vi.fn().mockImplementationOnce(async () => {
        failedAt = Date.now();
        throw new Error('Unavailable');
      }),
    );
    const { result } = mount();
    await waitFor(() => expect(result.current).toEqual({ isEmpty: true }));
    vi.mocked(fetch).mockResolvedValue(
      new Response(JSON.stringify(devices({ devices: [device({ health: health('unreachable') })] }))),
    );
    // The interval starts once the failure is in, so nothing is asked again 9 999 ms after the failed lookup.
    await vi.advanceTimersByTimeAsync(failedAt + 9_999 - Date.now());
    expect(fetch).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(1_000);
    await waitFor(() => expect(result.current.summary?.value).toBe('1 of 1 offline'));
  } finally {
    vi.useRealTimers();
  }
});

it('does not poll a resource whose flows use no Matter device', async () => {
  vi.useFakeTimers({ shouldAdvanceTime: true });
  try {
    await section(devices({ devices: [] }));
    await vi.advanceTimersByTimeAsync(30_000);
    expect(fetch).toHaveBeenCalledTimes(1);
  } finally {
    vi.useRealTimers();
  }
});

it('lists every device with its health and flows in the drawer', async () => {
  respond(devices({ sidecarAvailable: false, missing: [{ nodeId: '99', flows: [flow] }] }));
  render(<ResourceDevices resourceId={4} />, { wrapper });
  expect(await screen.findByRole('link', { name: 'Front door' })).toBeTruthy();
  expect(screen.getByText('Reachable')).toBeTruthy();
  expect(screen.getByText('Matter node 99: no longer in the fabric')).toBeTruthy();
  expect(screen.getByText(/sidecar is not connected/)).toBeTruthy();
  expect(screen.getAllByRole('link', { name: 'Flow "Main"' })).toHaveLength(2);
});

it('contributes a manager section', () => {
  const [contribution] = new MatterPlugin().getSlotContributions();
  expect(contribution).toMatchObject({
    key: 'matter-resource-devices',
    zone: 'manage',
    audience: 'managers',
    title: 'Matter devices',
  });
});
