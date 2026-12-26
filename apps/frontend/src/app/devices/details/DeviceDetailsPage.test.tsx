import '@testing-library/jest-dom/vitest';
import { cleanup, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { ApiError } from '@attraccess/react-query-client';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter, Route, Routes, useLocation } from 'react-router-dom';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { DeviceDetailsPage } from './DeviceDetailsPage';

const state = vi.hoisted(() => ({
  one: {} as object,
  uis: [] as object[],
  remove: vi.fn(),
  read: vi.fn(),
  toastError: vi.fn(),
}));
vi.mock('@attraccess/react-query-client', async (original) => ({
  ...(await original<typeof import('@attraccess/react-query-client')>()),
  useDevicesGetOne: () => state.one,
  useDevicesGetFlows: () => ({ data: { flows: [] } }),
  useDevicesGetReplacement: () => ({ data: undefined }),
  useDevicesApplyReplacement: () => ({ mutate: vi.fn(), isPending: false }),
  useDevicesReadState: () => ({ mutateAsync: state.read }),
  useDevicesRunAction: () => ({ mutateAsync: vi.fn() }),
  useDevicesRename: () => ({ mutateAsync: vi.fn(), isPending: false }),
  useDevicesDeleteOne: (_key: unknown, options: { onSuccess: () => void; onError: (error: unknown) => void }) => ({
    mutateAsync: async (variables: object) => {
      try {
        await state.remove(variables);
      } catch (error) {
        options.onError(error);
        throw error;
      }
      options.onSuccess();
    },
  }),
}));
vi.mock('../../../utils/live-updates', () => ({ useLiveUpdates: () => undefined }));
vi.mock('../ui/useDeviceUis', () => ({ useDeviceUis: () => state.uis }));
vi.mock('../../../hooks/useAuth', () => ({ useAuth: () => ({ hasPermission: () => true }) }));
vi.mock('../../../components/toastProvider', () => ({
  useToastMessage: () => ({ success: vi.fn(), error: state.toastError }),
}));

const text = (en: string) => ({ en, de: en });
const secondsAgo = (seconds: number) => new Date(Date.now() - seconds * 1_000).toISOString();
const reading = (value: unknown, patch: object = {}) => ({
  available: true,
  value,
  unit: null,
  observedAt: null,
  freshness: 'fresh',
  quality: null,
  reason: null,
  lastKnown: null,
  ...patch,
});
const part = {
  key: 'main',
  name: text('Hidden part name'),
  states: [
    { key: 'on', name: text('On'), type: 'boolean', readable: true, reading: reading(true) },
    {
      key: 'power',
      name: text('Power'),
      type: 'number',
      readable: true,
      reading: reading(null, { available: false, reason: 'device_unreachable' }),
    },
  ],
  events: [{ key: 'press', name: text('Pressed') }],
  actions: [
    {
      key: 'dim',
      name: text('Dim'),
      timeoutSeconds: 5,
      confirms: true,
      arguments: [{ key: 'level', name: text('Level'), type: 'number', required: true }],
    },
  ],
};
const plug = {
  provider: 'mqtt',
  providerName: 'MQTT device',
  id: 'd-1',
  name: 'Plug',
  health: { state: 'reachable', reason: null, since: null },
  picture: { provider: 'mqtt', product: null, logo: null, pending: false, images: [] },
  removable: true,
  renamable: true,
  attention: [],
  missing: null,
  parts: [part],
  flows: [] as object[],
};
const lamp = {
  ...plug,
  provider: 'shelly',
  providerName: 'Shelly',
  id: 's-1',
  name: 'Lamp',
  removable: false,
  renamable: false,
  parts: [],
};
const loaded = (device: object) => ({ data: device, error: null, refetch: vi.fn(), isFetching: false });
const shellyUi = (tabs: object[]) => ({
  ui: { provider: 'shelly', kinds: [], tabs },
  pluginName: 'shelly',
  manifestName: null,
});

function Location() {
  const { pathname } = useLocation();
  return <output data-testid="location">{pathname}</output>;
}
const page = (path: string, client = new QueryClient()) => (
  <QueryClientProvider client={client}>
    <MemoryRouter initialEntries={[path]}>
      <Routes>
        <Route path="/devices/:provider/:deviceId/*" element={<DeviceDetailsPage />} />
        <Route path="*" element={null} />
      </Routes>
      <Location />
    </MemoryRouter>
  </QueryClientProvider>
);
function show(path: string) {
  render(page(path));
}
const tabs = () => screen.getAllByRole('tab').map((tab) => tab.textContent);

it('shows an own picture in the header and on the Picture card, which offers to remove it', async () => {
  const images = [{ source: 'upload', url: '/cdn/own.webp' }];
  state.one = loaded({ ...lamp, picture: { ...plug.picture, images } });
  show('/devices/shelly/s-1/settings');
  expect(await screen.findByText('Your picture')).toBeInTheDocument();
  expect(screen.getByRole('button', { name: 'Remove picture' })).toBeInTheDocument();
  expect(document.querySelectorAll('img[src$="/cdn/own.webp"]')).toHaveLength(2);
});

beforeEach(() => {
  state.uis = [];
  state.remove.mockReset().mockResolvedValue(undefined);
  state.read.mockReset();
});
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

it('offers Overview, Settings, Flows and the plugin tabs labelled with the provider, without the broken ones', () => {
  state.one = loaded({ ...lamp, flows: [{ id: 1 }, { id: 2 }] });
  state.uis = [
    shellyUi([
      { key: 'firmware', title: 'Firmware', render: () => <p>firmware page</p> },
      { key: 'settings', title: 'Takes a core tab', render: () => null },
      {
        key: 'broken',
        title: 'Broken',
        isVisible: () => {
          throw new Error('boom');
        },
        render: () => null,
      },
      { key: 'other', title: 'Not for this device', isVisible: () => false, render: () => null },
    ]),
  ];
  show('/devices/shelly/s-1');
  expect(tabs()).toEqual(['Overview', 'Settings', 'Flows (2)', 'Firmware · Shelly']);
});

it('opens a plugin tab, and a plugin tab that throws leaves the rest of the page standing', () => {
  vi.spyOn(console, 'error').mockImplementation(() => undefined);
  state.one = loaded(lamp);
  state.uis = [
    shellyUi([
      { key: 'firmware', title: 'Firmware', render: () => <p>firmware page</p> },
      {
        key: 'crash',
        title: 'Crash',
        render: () => {
          throw new Error('plugin bug');
        },
      },
    ]),
  ];
  show('/devices/shelly/s-1/firmware');
  expect(screen.getByText('firmware page')).toBeInTheDocument();
  cleanup();
  show('/devices/shelly/s-1/crash');
  expect(screen.getByRole('heading', { level: 1, name: 'Lamp' })).toBeInTheDocument();
  expect(tabs()).toEqual(['Overview', 'Settings', 'Flows (0)', 'Firmware · Shelly', 'Crash · Shelly']);
  expect(console.error).toHaveBeenCalled();
});

it('hides Settings and the plugin tabs of a device that is missing, and shows none of them', () => {
  state.one = loaded({ ...lamp, missing: 'device_missing' });
  state.uis = [shellyUi([{ key: 'firmware', title: 'Firmware', render: () => <p>firmware page</p> }])];
  show('/devices/shelly/s-1/firmware');
  expect(tabs()).toEqual(['Overview', 'Flows (0)']);
  expect(screen.queryByText('firmware page')).toBeNull();
  cleanup();
  show('/devices/shelly/s-1/settings');
  expect(screen.queryByTestId('device-settings')).toBeNull();
  expect(screen.getByText('This device no longer exists')).toBeInTheDocument();
});

it('names the device with its icon and provider, and offers Delete only when it can be removed', async () => {
  state.one = loaded(plug);
  state.uis = [{ ui: { provider: 'mqtt', deleteNotice: 'It also leaves its network.' } }];
  show('/devices/mqtt/d-1');
  const header = screen.getByRole('heading', { level: 1, name: 'Plug' }).closest('header') ?? document.body;
  expect(header.querySelector('svg')).not.toBeNull();
  expect(screen.getByText('MQTT device')).toBeInTheDocument();
  expect(screen.getByText('Reachable')).toBeInTheDocument();
  await userEvent.click(screen.getByRole('button', { name: 'More actions' }));
  await userEvent.click(await screen.findByRole('menuitem', { name: 'Delete' }));
  const dialog = await screen.findByRole('alertdialog', { name: 'Delete Plug?' });
  expect(dialog).toHaveTextContent('It also leaves its network.');
  await userEvent.click(within(dialog).getByRole('button', { name: 'Delete device' }));
  await waitFor(() => expect(state.remove).toHaveBeenCalledWith({ path: { provider: 'mqtt', deviceId: 'd-1' } }));
  await waitFor(() => expect(screen.getByTestId('location')).toHaveTextContent(/^\/devices$/));
  cleanup();
  state.one = loaded(lamp);
  show('/devices/shelly/s-1');
  expect(screen.getByText('Shelly')).toBeInTheDocument();
  expect(screen.queryByRole('button', { name: 'More actions' })).toBeNull();
});

it.each([
  [403, { message: 'Insufficient permissions' }, 'You do not have the permission to delete this device.'],
  // The answer brings its text in both languages.
  [404, { message: 'Not for users', text: { en: 'There is no such device.' } }, 'There is no such device.'],
])('says in the language of the user why the device was not deleted (%s), and stays', async (status, body, reason) => {
  state.remove.mockRejectedValueOnce(Object.assign(new Error('Refused'), { status, body }));
  state.one = loaded(plug);
  show('/devices/mqtt/d-1');
  await userEvent.click(screen.getByRole('button', { name: 'More actions' }));
  await userEvent.click(await screen.findByRole('menuitem', { name: 'Delete' }));
  const dialog = await screen.findByRole('alertdialog', { name: 'Delete Plug?' });
  await userEvent.click(within(dialog).getByRole('button', { name: 'Delete device' }));
  await waitFor(() =>
    expect(state.toastError).toHaveBeenCalledWith({
      title: 'The device could not be deleted',
      description: reason,
    }),
  );
  expect(screen.getByTestId('location')).toHaveTextContent('/devices/mqtt/d-1');
});

it('shows everything a device offers, and the flows with their nodes', () => {
  const node = { id: 'n', type: 'x', label: null, parts: ['main'], state: null, event: null, action: 'dim' };
  state.one = loaded({
    ...plug,
    attention: [{ key: 'battery', severity: 'warning', text: text('Battery low'), link: null }],
    health: { ...plug.health, since: '2026-12-01T10:00:00Z' },
    parts: [part, { ...part, key: 'second', name: text('Second socket'), events: [], actions: [] }],
    flows: [
      {
        id: 2,
        name: 'Flow 2',
        enabled: true,
        stopped: false,
        scope: 'resource',
        resourceId: 5,
        resourceName: 'Laser',
        nodes: [
          node,
          { ...node, id: 'm', action: 'gone' },
          { ...node, id: 'l', label: 'device', action: 'dim' },
          { ...node, id: 'x', label: 'Mine', action: null },
        ],
      },
    ],
  });
  show('/devices/mqtt/d-1');
  expect(screen.queryByText('Hidden part name')).toBeNull();
  expect(screen.getByRole('heading', { level: 2, name: 'Second socket' })).toBeInTheDocument();
  expect(screen.getAllByText('Not available: The device does not answer')).toHaveLength(2);
  expect(screen.getByRole('spinbutton', { name: 'Level' })).toBeInTheDocument();
  expect(screen.getByText('Battery low')).toBeInTheDocument();
  expect(screen.getByRole('heading', { level: 2, name: 'Events' })).toBeInTheDocument();
  cleanup();
  show('/devices/mqtt/d-1/flows');
  // Two nodes that use the same thing are one entry, which leads to the first.
  expect(screen.getByRole('link', { name: 'Dim' })).toHaveAttribute('href', '/resources/5/flows/2?node=n');
  expect(screen.getByRole('link', { name: 'gone' })).toBeInTheDocument();
  // A caption in front of the node links of each flow.
  expect(screen.getAllByText('Uses:').length).toBeGreaterThan(0);
  expect(screen.getByRole('link', { name: 'Mine' })).toBeInTheDocument();
});

it('says that a device is gone, could not be loaded or offers nothing', async () => {
  state.one = { error: new ApiError({} as never, { status: 404 } as never, 'Not Found') };
  show('/devices/mqtt/d-1');
  expect(screen.getByText('This device does not exist')).toBeInTheDocument();
  cleanup();
  const refetch = vi.fn();
  state.one = { error: new Error('offline'), refetch };
  show('/devices/mqtt/d-1');
  expect(screen.getByText('The device could not be loaded')).toBeInTheDocument();
  await userEvent.click(screen.getByRole('button', { name: 'Try again' }));
  expect(refetch).toHaveBeenCalled();
  cleanup();
  state.one = {};
  show('/devices/mqtt/d-1');
  expect(screen.getByLabelText('Loading the device…')).toBeInTheDocument();
  cleanup();
  state.one = { ...loaded(lamp), error: new Error('offline') };
  show('/devices/shelly/s-1');
  expect(screen.getByText(/values are not current/)).toBeInTheDocument();
  expect(screen.getByText(/offers no states, events or actions/)).toBeInTheDocument();
  cleanup();
  show('/devices/shelly/s-1/flows');
  expect(screen.getByText('No flow uses this device.')).toBeInTheDocument();
});

it('shows each value with how old it is, and reads the values again one after the other', async () => {
  const fresh = { ...part.states[0], reading: reading(true, { observedAt: secondsAgo(12) }) };
  state.one = loaded({ ...plug, parts: [{ ...part, states: [fresh, part.states[1]] }] });
  let answer: (value: unknown) => void = () => undefined;
  state.read.mockImplementation(
    ({ body }) => new Promise((resolve) => (answer = () => resolve({ ...body, reading: reading(false) }))),
  );
  show('/devices/mqtt/d-1');
  expect(screen.getByText(/1[2-3] s ago/)).toBeInTheDocument();
  await userEvent.click(screen.getByRole('button', { name: 'Read now' }));
  expect(state.read).toHaveBeenCalledTimes(1);
  answer(undefined);
  await waitFor(() => expect(state.read).toHaveBeenCalledTimes(2));
  expect(state.read.mock.calls.map(([{ body }]) => body.state)).toEqual(['on', 'power']);
  answer(undefined);
});

it('shows the events card for MQTT and plugin devices, never for an HTTP device', () => {
  state.one = loaded({ ...plug, provider: 'http', providerName: 'HTTP device' });
  show('/devices/http/d-1');
  expect(screen.queryByRole('heading', { name: 'Events' })).toBeNull();
  cleanup();
  state.one = loaded({ ...lamp, parts: [part] });
  show('/devices/shelly/s-1');
  expect(screen.getByRole('heading', { name: 'Events' })).toBeInTheDocument();
  expect(screen.getByText('None yet.')).toBeInTheDocument();
});

it('renders neither the Settings tab nor a plugin tab again for a push of values, but does for a new name', () => {
  const renders = { section: 0, tab: 0 };
  const counting = (counted: keyof typeof renders) => () => {
    renders[counted] += 1;
    return <p>{counted}</p>;
  };
  const withPower = (watts: number) => ({
    ...part,
    states: [part.states[0], { ...part.states[1], reading: reading(watts) }],
  });
  state.uis = [
    {
      ui: {
        provider: 'shelly',
        kinds: [],
        sections: [{ key: 'password', title: 'Password', render: counting('section') }],
        tabs: [{ key: 'firmware', title: 'Firmware', render: counting('tab') }],
      },
      pluginName: 'shelly',
      manifestName: null,
    },
  ];
  const client = new QueryClient();
  for (const [path, counted] of [
    ['/devices/shelly/s-1/settings', 'section'],
    ['/devices/shelly/s-1/firmware', 'tab'],
  ] as const) {
    state.one = loaded({ ...lamp, parts: [withPower(5)] });
    const { rerender, unmount } = render(page(path, client));
    const before = renders[counted];
    expect(before).toBeGreaterThan(0);
    // A push puts new readings and a new, equal health into the device.
    state.one = loaded({ ...lamp, health: { ...lamp.health }, parts: [withPower(7)] });
    rerender(page(path, client));
    expect(renders[counted]).toBe(before);
    state.one = loaded({ ...lamp, name: 'Desk lamp', parts: [withPower(7)] });
    rerender(page(path, client));
    expect(renders[counted]).toBeGreaterThan(before);
    unmount();
  }
});
