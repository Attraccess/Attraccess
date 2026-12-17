import '@testing-library/jest-dom/vitest';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { ApiError } from '@attraccess/react-query-client';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { createMemoryRouter, RouterProvider, useNavigate, useParams } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { CustomDeviceDefinition } from '../custom/CustomDeviceDefinition';
import { NewDevice } from '../start/NewDevice';

const api = vi.hoisted(() => ({
  device: {} as object,
  servers: {} as object,
  create: vi.fn(),
  update: vi.fn(),
  connection: vi.fn(),
  state: vi.fn(),
  action: vi.fn(),
  event: vi.fn(),
  askFlows: vi.fn(),
}));
vi.mock('@attraccess/react-query-client', async (original) => ({
  ...(await original<typeof import('@attraccess/react-query-client')>()),
  useMqttServersGetAll: () => api.servers,
  useCustomDevicesGetOneById: () => api.device,
  useCustomDevicesCreateOne: () => ({ mutateAsync: api.create }),
  useCustomDevicesUpdateOne: () => ({ mutateAsync: api.update }),
  useCustomDevicesTestConnection: () => ({ mutateAsync: api.connection }),
  useCustomDevicesTestState: () => ({ mutateAsync: api.state }),
  useCustomDevicesTestAction: () => ({ mutateAsync: api.action }),
  useCustomDevicesTestEvent: () => ({ mutateAsync: api.event }),
  useDevicesGetFlows: (options: object) => {
    api.askFlows(options);
    return { data: { flows: [{ id: 2, name: 'Start', enabled: true, resourceId: 5, resourceName: 'Laser' }] } };
  },
}));
vi.mock('../../../components/toastProvider', () => ({
  useToastMessage: () => ({ success: vi.fn(), error: vi.fn() }),
}));

const invalid = (...issues: { path: string; message: string }[]) => ({
  body: { code: 'CUSTOM_DEVICE_INVALID', issues },
});

function NewPage() {
  const navigate = useNavigate();
  return (
    <NewDevice onAdded={(id) => navigate(`/devices/custom/${id}/details`)} onCancel={() => navigate('/devices')} />
  );
}
function EditPage() {
  const { deviceId = '' } = useParams();
  return <CustomDeviceDefinition deviceId={deviceId} onSaved={() => undefined} />;
}

function show(path: string) {
  const router = createMemoryRouter(
    [
      { path: '/devices/custom/new', element: <NewPage /> },
      { path: '/devices/custom/:deviceId/edit', element: <EditPage /> },
      { path: '*', element: <p>Elsewhere</p> },
    ],
    { initialEntries: [path] },
  );
  render(
    <QueryClientProvider client={new QueryClient()}>
      <RouterProvider router={router} />
    </QueryClientProvider>,
  );
  return router;
}

const field = (path: string) => document.querySelector<HTMLInputElement>(`[data-cy="device-field-${path}"]`);
const type = (path: string, value: string) => fireEvent.change(field(path) as HTMLInputElement, { target: { value } });
const press = (name: string | RegExp) => userEvent.click(screen.getByRole('button', { name }));
const cy = (name: string) => document.querySelector(`[data-cy="${name}"]`) as HTMLElement;

beforeEach(() => {
  vi.clearAllMocks();
  api.servers = { data: [{ id: 3, name: 'Broker' }] };
  api.create.mockResolvedValue({ id: 'new-id' });
  api.update.mockResolvedValue({ id: 'd-1' });
});
afterEach(cleanup);

describe('a new device', () => {
  const start = async () => {
    const router = show('/devices/custom/new');
    await press('Start empty');
    return router;
  };

  it('is created with keys from the names, and then opened', async () => {
    const router = await start();
    type('name', 'Plug');
    await press('Add HTTP address');
    type('connections.0.baseUrl', 'http://192.168.1.20');
    await press('Add state');
    type('states.0.name', 'Tür offen');
    type('states.0.source.path', '/door');
    await press('Add action');
    type('actions.0.name', 'Open');
    type('actions.0.request.path', '/open');
    await press('Create device');

    await waitFor(() => expect(router.state.location.pathname).toBe('/devices/custom/new-id/details'));
    expect(api.create.mock.calls[0][0].body).toMatchObject({
      name: 'Plug',
      definition: {
        connections: [{ id: 'http', baseUrl: 'http://192.168.1.20' }],
        states: [{ key: 'tuer_offen', source: { connectionId: 'http', path: '/door' } }],
        actions: [{ key: 'open', request: { connectionId: 'http', path: '/open' } }],
      },
    });
  });

  it('starts in the name, and says that it is missing together with everything else', async () => {
    await start();
    expect(field('name')).toHaveFocus();
    api.create.mockRejectedValue(
      invalid({ path: 'name', message: 'Enter a name.' }, { path: 'states.0.key', message: 'This key is used twice' }),
    );
    await press('Create device');
    expect(await screen.findByText('Name: Enter a name.')).toBeInTheDocument();
    expect(screen.getByText(/This key is used twice/)).toBeInTheDocument();
  });

  it('shows what the API does not accept at the field, until it is changed', async () => {
    await start();
    type('name', 'Plug');
    await press('Add state');
    type('states.0.name', 'Power');
    api.create.mockRejectedValue(
      invalid({ path: 'states.0.source.pollSeconds', message: 'Too small: expected number to be >=5' }),
    );
    expect(field('states.0.source.pollSeconds')).toBeNull();
    await press('Create device');
    // The field is under "More settings", which opens by itself.
    expect(
      await screen.findByText('States, Power, Ask every (seconds): This is missing or not valid'),
    ).toBeInTheDocument();
    const poll = field('states.0.source.pollSeconds') as HTMLInputElement;
    expect(poll).toHaveAttribute('aria-invalid', 'true');
    await userEvent.clear(poll);
    await userEvent.type(poll, '10{Tab}');
    await waitFor(() => expect(screen.queryByText(/States, Power, Ask/)).toBeNull());
  });

  it('inserts an input of an action where it belongs, and follows its name', async () => {
    await start();
    await press('Add action');
    await press('Add input');
    type('actions.0.arguments.0.name', 'Level');
    await press('Insert input: Full address');
    await userEvent.click(await screen.findByRole('menuitem', { name: 'Level' }));
    expect(field('actions.0.request.path')).toHaveValue('{{args.level}}');
    type('actions.0.arguments.0.name', 'Brightness');
    expect(field('actions.0.request.path')).toHaveValue('{{args.brightness}}');
  });

  it('asks before it is left with changes', async () => {
    const router = await start();
    type('name', 'Plug');
    await press('Cancel');
    const dialog = await screen.findByRole('alertdialog', { name: 'Leave without saving?' });
    await userEvent.click(within(dialog).getByRole('button', { name: 'Leave' }));
    await waitFor(() => expect(router.state.location.pathname).toBe('/devices'));
  });

  it('starts from a template once its questions are answered', async () => {
    show('/devices/custom/new');
    await press('Tasmota plug (MQTT)');
    await press('Continue');
    expect(screen.getAllByText('Fill this in').length).toBeGreaterThan(0);
    await userEvent.click(cy('device-server-select').querySelector('button') as HTMLElement);
    await userEvent.click(await screen.findByRole('option', { name: 'Broker' }));
    fireEvent.change(cy('device-template-topic'), { target: { value: 'tasmota_1' } });
    await press('Continue');
    expect(screen.getByRole('button', { name: 'Power' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'MQTT: Broker' })).toBeInTheDocument();

    // What the template filled in is saved nowhere yet.
    await press('Cancel');
    expect(await screen.findByRole('alertdialog', { name: 'Leave without saving?' })).toBeInTheDocument();
  });

  it('can be left without a question while it is empty', async () => {
    const router = await start();
    await press('Cancel');
    await waitFor(() => expect(router.state.location.pathname).toBe('/devices'));
  });

  it('leads to the first MQTT server, and tries again when the servers could not be loaded', async () => {
    api.servers = { data: [] };
    await start();
    await press('Add MQTT server');
    expect(screen.getByRole('link', { name: 'Add an MQTT server' })).toHaveAttribute('href', '/devices/mqtt/servers');
    cleanup();
    const refetch = vi.fn();
    api.servers = { isError: true, refetch };
    await start();
    await press('Add MQTT server');
    expect(screen.getByText('The MQTT servers could not be loaded')).toBeInTheDocument();
    await press('Try again');
    expect(refetch).toHaveBeenCalledOnce();
  });
});

describe('a saved device', () => {
  const connections = [
    { id: 'mqtt', kind: 'mqtt', serverId: 3 },
    {
      id: 'http',
      kind: 'http',
      baseUrl: 'http://192.168.1.20',
      login: { type: 'basic', username: 'admin', password: null },
    },
  ];
  const mqtt = { connectionId: 'mqtt', topic: 'plug/x' };
  beforeEach(() => {
    api.device = {
      data: {
        id: 'd-1',
        name: 'Plug',
        storedSecrets: ['connections.1.login.password'],
        definition: {
          connections,
          states: [{ key: 'on', name: 'Is on', type: 'boolean', source: { kind: 'mqtt', ...mqtt } }],
          events: [{ key: 'press', name: 'Pressed', ...mqtt }],
          actions: [
            {
              key: 'dim',
              name: 'Dim',
              request: { kind: 'mqtt', ...mqtt, payload: '{{args.level}}' },
              arguments: [{ key: 'level', name: 'Level', type: 'number', default: 50, unit: '%' }],
            },
          ],
        },
      },
    };
    show('/devices/custom/d-1/edit');
  });

  it('keeps stored passwords unless they are replaced, and never shows them', async () => {
    await press('HTTP: http://192.168.1.20');
    expect(screen.getByText('Stored. It is never shown.')).toBeInTheDocument();
    await press('Save');
    await waitFor(() => expect(api.update).toHaveBeenCalled());
    expect(api.update.mock.calls[0][0]).toMatchObject({
      path: { id: 'd-1' },
      body: { definition: { connections: [{}, { login: { password: null } }] } },
    });
  });

  it('asks for the password again when the API says that the address changed', async () => {
    api.update.mockRejectedValue(
      invalid({
        path: 'connections.1.login.password',
        message: 'The address changed. Enter this secret again, so it is not sent to another server unnoticed.',
      }),
    );
    await press('Save');
    await waitFor(() => expect(field('connections.1.login.password')).toBeInTheDocument());
    type('connections.1.login.password', 'secret');
    api.update.mockResolvedValue({ id: 'd-1' });
    await press('Save');
    await waitFor(() => expect(api.update).toHaveBeenCalledTimes(2));
    expect(api.update.mock.calls[1][0].body.definition.connections[1].login.password).toBe('secret');
  });

  it('keeps the key of a renamed state', async () => {
    await press('Is on');
    type('states.0.name', 'Switched on');
    await press('Save');
    await waitFor(() => expect(api.update).toHaveBeenCalled());
    expect(api.update.mock.calls[0][0].body.definition.states[0]).toMatchObject({ key: 'on', name: 'Switched on' });
  });

  it('lists the flows that use an action before it is removed', async () => {
    await press('Remove action Dim');
    const dialog = await screen.findByRole('alertdialog', { name: 'Remove the action Dim?' });
    expect(api.askFlows).toHaveBeenCalledWith({
      path: { provider: 'custom', deviceId: 'd-1' },
      query: { action: 'dim' },
    });
    expect(within(dialog).getByRole('link', { name: 'Start (Laser)' })).toBeInTheDocument();
    await userEvent.click(within(dialog).getByRole('button', { name: 'Remove' }));
    await waitFor(() => expect(screen.queryByRole('button', { name: 'Dim' })).toBeNull());
  });

  it('names what goes over a connection before it is removed', async () => {
    await userEvent.click(screen.getAllByRole('button', { name: /^Remove connection / })[0]);
    const dialog = await screen.findByRole('alertdialog', { name: 'Remove this connection?' });
    expect(dialog).toHaveTextContent('Is onPressedDim');
  });

  it('tests a connection', async () => {
    api.connection.mockResolvedValue({ works: false, reason: 'timeout', status: null });
    await press('MQTT: Broker');
    await press('Test connection');
    expect(await screen.findByText(/does not work: There was no answer in time/)).toBeInTheDocument();
    expect(api.connection.mock.calls[0][0].body).toMatchObject({ connectionId: 'mqtt', deviceId: 'd-1' });
  });

  it('reads a state and shows the answer beside the value', async () => {
    const reading = { available: true, value: true, reason: null, lastKnown: null };
    api.state.mockResolvedValue({ raw: '{"POWER":"ON"}', truncated: false, reading });
    await press('Is on');
    await press('Read now');
    expect(await screen.findByText('{"POWER":"ON"}')).toBeInTheDocument();
    expect(cy('device-test-state-result')).toHaveTextContent('Value: On');
  });

  it('says that a value over MQTT may take a while', async () => {
    api.state.mockReturnValue(new Promise(() => undefined));
    await press('Is on');
    await press('Read now');
    expect(await screen.findByText(/Waiting up to 30 seconds/)).toBeInTheDocument();
  });

  it('runs an action only after asking, with the values entered for it', async () => {
    api.action.mockResolvedValue({ outcome: 'confirmed', reason: null, data: { ok: 1 }, truncated: false });
    await press('Dim');
    expect(field('arguments.level')).toHaveValue('50');
    await press('Try it');
    expect(api.action).not.toHaveBeenCalled();
    await userEvent.click(
      within(await screen.findByRole('alertdialog', { name: 'Really run Dim?' })).getByRole('button', {
        name: 'Run now',
      }),
    );
    expect(await screen.findByText('Done. The device confirmed it.')).toBeInTheDocument();
    expect(api.action.mock.calls[0][0].body).toMatchObject({ actionKey: 'dim', arguments: { level: 50 } });
  });

  it('cannot run an action twice at once by editing it meanwhile', async () => {
    api.action.mockReturnValue(new Promise(() => undefined));
    await press('Dim');
    await press('Try it');
    const dialog = await screen.findByRole('alertdialog', { name: 'Really run Dim?' });
    await userEvent.click(within(dialog).getByRole('button', { name: 'Run now' }));
    await waitFor(() => expect(screen.queryByRole('alertdialog')).toBeNull());
    type('actions.0.request.topic', 'plug/y');
    await userEvent.click(document.querySelector('[data-cy="device-test-action"]') as HTMLElement);
    expect(screen.queryByRole('alertdialog')).toBeNull();
    expect(api.action).toHaveBeenCalledOnce();
  });

  it('drops the result of an action once it is edited, and keeps the values entered for it', async () => {
    api.action.mockResolvedValue({ outcome: 'confirmed', reason: null, data: null, truncated: false });
    await press('Dim');
    const level = field('arguments.level') as HTMLInputElement;
    await userEvent.clear(level);
    await userEvent.type(level, '70{Tab}');
    await press('Try it');
    const dialog = await screen.findByRole('alertdialog', { name: 'Really run Dim?' });
    await userEvent.click(within(dialog).getByRole('button', { name: 'Run now' }));
    expect(await screen.findByText('Done. The device confirmed it.')).toBeInTheDocument();
    type('actions.0.request.topic', 'plug/y');
    expect(screen.queryByText('Done. The device confirmed it.')).toBeNull();
    expect(field('arguments.level')).toHaveValue('70');
  });

  it('listens for an event and shows what did not count', async () => {
    const message = { topic: 'plug/x', text: 'other', retained: false, receivedAt: '' };
    api.event.mockResolvedValue({ event: null, reason: 'no_reply', ignored: [message] });
    await press('Pressed');
    await press('Listen for 30 seconds');
    expect(await screen.findByText(/No event arrived within 30 seconds/)).toBeInTheDocument();
    expect(screen.getByText('plug/x: other')).toBeInTheDocument();
  });

  it('says when a test could not be run', async () => {
    api.event.mockRejectedValue(new Error('offline'));
    await press('Pressed');
    await press('Listen for 30 seconds');
    expect(await screen.findByText('offline')).toBeInTheDocument();
  });
});

it('says that a device to edit does not exist', () => {
  api.device = { error: new ApiError({} as never, { status: 404 } as never, 'Not Found') };
  show('/devices/custom/d-1/edit');
  expect(screen.getByText('The device could not be loaded')).toBeInTheDocument();
});
