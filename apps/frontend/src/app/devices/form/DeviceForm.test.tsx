import '@testing-library/jest-dom/vitest';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { ApiError } from '@attraccess/react-query-client';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { createMemoryRouter, RouterProvider, useNavigate, useParams } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { AddHttpDevice } from '../custom/AddHttpDevice';
import { AddMqttDevice } from '../custom/AddMqttDevice';
import { HttpDeviceDefinition } from '../custom/HttpDeviceDefinition';
import { MqttDeviceDefinition } from '../custom/MqttDeviceDefinition';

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
  asked: new Set<string>(),
}));
vi.mock('@attraccess/react-query-client', async (original) => {
  const kind = (name: string) => ({
    [`use${name}DevicesGetOneById`]: () => {
      api.asked.add(name);
      return api.device;
    },
    [`use${name}DevicesCreateOne`]: () => ({ mutateAsync: (...args: unknown[]) => api.create(name, ...args) }),
    [`use${name}DevicesUpdateOne`]: () => ({ mutateAsync: (...args: unknown[]) => api.update(name, ...args) }),
    [`use${name}DevicesTestConnection`]: () => ({ mutateAsync: api.connection }),
    [`use${name}DevicesTestState`]: () => ({ mutateAsync: api.state }),
    [`use${name}DevicesTestAction`]: () => ({ mutateAsync: api.action }),
  });
  return {
    ...(await original<typeof import('@attraccess/react-query-client')>()),
    useMqttServersGetAll: () => api.servers,
    ...kind('Http'),
    ...kind('Mqtt'),
    useMqttDevicesTestEvent: () => ({ mutateAsync: api.event }),
    useMqttDevicesDiscover: () => ({ mutate: vi.fn(), data: { devices: [], servers: [], reason: null } }),
    useDevicesGetFlows: (options: object) => {
      api.askFlows(options);
      return { data: { flows: [{ id: 2, name: 'Start', enabled: true, resourceId: 5, resourceName: 'Laser' }] } };
    },
  };
});
// The form listens for MQTT messages only with this permission; LiveSuggestions.test covers that.
vi.mock('../../../hooks/useAuth', () => ({ useAuth: () => ({ hasPermission: () => false }) }));
vi.mock('../../../components/toastProvider', () => ({
  useToastMessage: () => ({ success: vi.fn(), error: vi.fn() }),
}));

const invalid = (...issues: { path: string; message: string }[]) => ({
  body: { code: 'CUSTOM_DEVICE_INVALID', issues },
});

/** What the form sent: the call is `(kind, request)`. */
const sent = (call: ReturnType<typeof vi.fn>, index = 0) => ({
  kind: call.mock.calls[index][0] as string,
  ...call.mock.calls[index][1],
});

function NewHttp() {
  const navigate = useNavigate();
  return (
    <AddHttpDevice onAdded={(id) => navigate(`/devices/http/${id}/details`)} onCancel={() => navigate('/devices')} />
  );
}
function NewMqtt() {
  const navigate = useNavigate();
  return (
    <AddMqttDevice onAdded={(id) => navigate(`/devices/mqtt/${id}/details`)} onCancel={() => navigate('/devices')} />
  );
}
function EditHttp() {
  const { deviceId = '' } = useParams();
  return <HttpDeviceDefinition deviceId={deviceId} onSaved={() => undefined} />;
}
function EditMqtt() {
  const { deviceId = '' } = useParams();
  return <MqttDeviceDefinition deviceId={deviceId} onSaved={() => undefined} />;
}

function show(path: string) {
  const router = createMemoryRouter(
    [
      { path: '/devices/http/new', element: <NewHttp /> },
      { path: '/devices/mqtt/new', element: <NewMqtt /> },
      { path: '/devices/http/:deviceId/edit', element: <EditHttp /> },
      { path: '/devices/mqtt/:deviceId/edit', element: <EditMqtt /> },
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
/** Enters a value and leaves the field, as somebody filling in the form does. */
const type = (path: string, value: string) => {
  const input = field(path) as HTMLInputElement;
  fireEvent.change(input, { target: { value } });
  fireEvent.blur(input);
};
const press = (name: string | RegExp) => userEvent.click(screen.getByRole('button', { name }));
const cy = (name: string) => document.querySelector(`[data-cy="${name}"]`) as HTMLElement;

beforeEach(() => {
  vi.clearAllMocks();
  api.asked.clear();
  api.servers = { data: [{ id: 3, name: 'Broker' }] };
  api.create.mockResolvedValue({ id: 'new-id' });
  api.update.mockResolvedValue({ id: 'd-1' });
});
afterEach(cleanup);

describe('a new HTTP device', () => {
  const start = async () => {
    const router = show('/devices/http/new');
    await press('Start empty');
    return router;
  };

  it('is created over the HTTP route with keys from the names, and then opened', async () => {
    const router = await start();
    type('name', 'Plug');
    type('connections.0.baseUrl', 'http://192.168.1.20');
    await press('Add state');
    type('states.0.name', 'Tür offen');
    type('states.0.source.path', '/door');
    await press('Add action');
    type('actions.0.name', 'Open');
    type('actions.0.request.path', '/open');
    await press('Create device');

    await waitFor(() => expect(router.state.location.pathname).toBe('/devices/http/new-id/details'));
    expect(sent(api.create)).toMatchObject({
      kind: 'Http',
      body: {
        name: 'Plug',
        definition: {
          connections: [{ id: 'http', baseUrl: 'http://192.168.1.20' }],
          states: [{ key: 'tuer_offen', source: { connectionId: 'http', path: '/door' } }],
          actions: [{ key: 'open', request: { connectionId: 'http', path: '/open' } }],
        },
      },
    });
    // An HTTP device has no events and no availability.
    expect(Object.keys(sent(api.create).body.definition)).not.toEqual(expect.arrayContaining(['events']));
    expect(sent(api.create).body.definition).not.toHaveProperty('availability');
  });

  it('has no fields of MQTT: no server, no availability, no events, no topics', async () => {
    await start();
    // The cards stand right under the page's h1.
    expect(screen.getByRole('heading', { level: 2, name: 'General' })).toBeInTheDocument();
    expect(screen.getByText('Connection')).toBeInTheDocument();
    expect(screen.getByText('States')).toBeInTheDocument();
    expect(screen.getByText('Actions')).toBeInTheDocument();
    expect(screen.queryByText('Events')).toBeNull();
    expect(screen.queryByText('Availability')).toBeNull();
    expect(field('serverId')).toBeNull();
    expect(cy('device-availability')).toBeNull();
    expect(screen.queryByRole('button', { name: /Add event|Add MQTT|Add HTTP/ })).toBeNull();
    await press('Add state');
    await press('Add action');
    expect(field('states.0.source.topic')).toBeNull();
    expect(field('states.0.source.path')).not.toBeNull();
    expect(field('actions.0.request.topic')).toBeNull();
    expect(field('actions.0.request.path')).not.toBeNull();
    expect(screen.getByText(/Insert them into the path or the content to send\./)).toBeInTheDocument();
    // Nothing suggests from live MQTT messages, and no connection says that it listens.
    expect(screen.queryByRole('combobox')).toBeNull();
    expect(cy('device-listening')).toBeNull();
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
    await press('Insert input: Path');
    await userEvent.click(await screen.findByRole('menuitem', { name: 'Level' }));
    expect(field('actions.0.request.path')).toHaveValue('{{args.level}}');
    type('actions.0.arguments.0.name', 'Brightness');
    expect(field('actions.0.request.path')).toHaveValue('{{args.brightness}}');
  });

  describe.each([
    ['HTTP', 'actions.0.request.path'],
    ['MQTT', 'actions.0.request.topic'],
  ])('with a hand-written placeholder in an action of an %s device', (kind, TEXT) => {
    const NAME = 'actions.0.arguments.0.name';
    const KEY = 'actions.0.arguments.0.key';
    const startWithPlaceholders = async () => {
      show(`/devices/${kind.toLowerCase()}/new`);
      if (kind === 'MQTT') await press('My device is not listed');
      await press('Start empty');
      await press('Add action');
      await press('Add input');
      type(TEXT, '{{args.value}}/{{args.speed}}');
    };
    const retype = async (path: string, text: string) => {
      await userEvent.clear(field(path) as HTMLElement);
      await userEvent.type(field(path) as HTMLElement, text);
    };

    it('leaves it alone while a longer name passes through it', async () => {
      await startWithPlaceholders();
      await retype(NAME, 'Speed max');
      await userEvent.tab();
      expect(field(TEXT)).toHaveValue('{{args.speed_max}}/{{args.speed}}');
    });

    it('takes it once the name ends there, and moves both on a later rename', async () => {
      await startWithPlaceholders();
      await retype(NAME, 'Speed');
      await userEvent.tab();
      expect(field(TEXT)).toHaveValue('{{args.speed}}/{{args.speed}}');
      await retype(NAME, 'Rpm');
      await userEvent.tab();
      expect(field(TEXT)).toHaveValue('{{args.rpm}}/{{args.rpm}}');
    });

    it('waits while another window is in front, as the name may go on', async () => {
      await startWithPlaceholders();
      await retype(NAME, 'Speed');
      // The browser blurs the field but leaves it the active element.
      fireEvent.blur(field(NAME) as HTMLElement);
      expect(field(TEXT)).toHaveValue('{{args.value}}/{{args.speed}}');
      await userEvent.type(field(NAME) as HTMLElement, ' max');
      await userEvent.tab();
      expect(field(TEXT)).toHaveValue('{{args.speed_max}}/{{args.speed}}');
    });

    it('does the same for a typed key', async () => {
      await startWithPlaceholders();
      for (const more of screen.getAllByRole('button', { name: /More settings/ })) {
        if (!field(KEY)) await userEvent.click(more);
      }
      await retype(KEY, 'speed_max');
      await userEvent.tab();
      expect(field(TEXT)).toHaveValue('{{args.speed_max}}/{{args.speed}}');
    });

    it('saves the same while the name field still has the focus', async () => {
      await startWithPlaceholders();
      await retype(NAME, 'Speed max');
      // Without the focus leaving the field.
      fireEvent.click(screen.getByRole('button', { name: 'Create device' }));
      await waitFor(() => expect(api.create).toHaveBeenCalled());
      const { arguments: inputs, request } = sent(api.create).body.definition.actions[0];
      expect(inputs[0].key).toBe('speed_max');
      expect(JSON.stringify(request)).toContain('{{args.speed_max}}/{{args.speed}}');
    });
  });

  describe('with an input whose key is typed by hand', () => {
    const KEY = 'actions.0.arguments.0.key';
    const PATH = 'actions.0.request.path';
    const startWithInput = async () => {
      await start();
      type('name', 'Plug');
      type('connections.0.baseUrl', 'http://192.168.1.20');
      await press('Add action');
      type('actions.0.name', 'Set');
      await press('Add input');
      type('actions.0.arguments.0.name', 'Level');
      type(PATH, '/set?v={{args.level}}');
      // Several cards have such settings: open them until the input's key shows.
      for (const more of screen.getAllByRole('button', { name: /More settings/ })) {
        if (!field(KEY)) await userEvent.click(more);
      }
    };

    it('saves the key with the placeholders that use it', async () => {
      await startWithInput();
      for (const key of ['', 'p', 'power']) type(KEY, key);
      expect(field(PATH)).toHaveValue('/set?v={{args.power}}');
      await press('Create device');
      expect(sent(api.create).body.definition.actions[0]).toMatchObject({
        arguments: [{ key: 'power' }],
        request: { path: '/set?v={{args.power}}' },
      });
      expect(sent(api.create).body.definition.actions[0].arguments[0]).not.toHaveProperty('placedKey');
    });

    it('sends an emptied key as it is, so that the API reports it at the field', async () => {
      await startWithInput();
      type(KEY, '');
      // Inserted meanwhile under the key the path still uses.
      await press('Insert input: Path');
      await userEvent.click(await screen.findByRole('menuitem', { name: 'Level' }));
      expect(field(PATH)?.value).not.toContain('{{args.}}');
      expect(field(PATH)?.value.match(/\{\{args\.level\}\}/g)).toHaveLength(2);

      api.create.mockRejectedValue(invalid({ path: KEY, message: 'Use letters' }));
      await press('Create device');
      expect(sent(api.create).body.definition.actions[0].arguments[0].key).toBe('');
      await waitFor(() => expect(field(KEY)).toHaveAttribute('aria-invalid', 'true'));
    });

    it('takes the key of another input once that one is removed', async () => {
      await startWithInput();
      await press('Add input');
      type('actions.0.arguments.1.name', 'Other');
      type(KEY, 'other');
      expect(field(PATH)).toHaveValue('/set?v={{args.level}}');
      await press('Remove input Other');
      expect(field(PATH)).toHaveValue('/set?v={{args.other}}');
    });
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
    show('/devices/http/new');
    await press('Switch (HTTP)');
    await press('Continue');
    expect(screen.getAllByText('Fill this in').length).toBeGreaterThan(0);
    fireEvent.change(cy('device-template-address'), { target: { value: 'http://192.168.1.20' } });
    fireEvent.change(cy('device-template-onPath'), { target: { value: '/on' } });
    fireEvent.change(cy('device-template-offPath'), { target: { value: '/off' } });
    await press('Continue');
    expect(screen.getByRole('button', { name: 'Switch on' })).toBeInTheDocument();
    expect(field('connections.0.baseUrl')).toHaveValue('http://192.168.1.20');

    // What the template filled in is saved nowhere yet.
    await press('Cancel');
    expect(await screen.findByRole('alertdialog', { name: 'Leave without saving?' })).toBeInTheDocument();
  });

  it('can be left without a question while it is empty', async () => {
    const router = await start();
    await press('Cancel');
    await waitFor(() => expect(router.state.location.pathname).toBe('/devices'));
  });
});

describe('a new MQTT device that is not listed', () => {
  const start = async () => {
    const router = show('/devices/mqtt/new');
    await press('My device is not listed');
    await press('Start empty');
    return router;
  };

  it('is created over the MQTT route, on the only server, without asking for it', async () => {
    const router = await start();
    type('name', 'Plug');
    await press('Add state');
    type('states.0.name', 'Power');
    type('states.0.source.topic', 'stat/plug/POWER');
    await press('Add action');
    type('actions.0.name', 'Switch');
    type('actions.0.request.topic', 'cmnd/plug/POWER');
    await press('Create device');

    await waitFor(() => expect(router.state.location.pathname).toBe('/devices/mqtt/new-id/details'));
    expect(sent(api.create)).toMatchObject({
      kind: 'Mqtt',
      body: {
        name: 'Plug',
        definition: {
          serverId: 3,
          states: [{ key: 'power', source: { topic: 'stat/plug/POWER' } }],
          actions: [{ key: 'switch', request: { topic: 'cmnd/plug/POWER' } }],
        },
      },
    });
    expect(sent(api.create).body.definition).not.toHaveProperty('connections');
  });

  it('has the fields of MQTT only: server, availability, events, topics', async () => {
    await start();
    expect(screen.getByRole('heading', { level: 2, name: 'MQTT server' })).toBeInTheDocument();
    expect(field('serverId')).not.toBeNull();
    expect(screen.getByText('Availability')).toBeInTheDocument();
    expect(screen.getByText('Events')).toBeInTheDocument();
    expect(field('connections.0.baseUrl')).toBeNull();
    expect(screen.queryByRole('button', { name: /Add HTTP|Set up the address/ })).toBeNull();
    await press('Add state');
    await press('Add action');
    await press('Add event');
    expect(field('states.0.source.topic')).not.toBeNull();
    expect(field('states.0.source.path')).toBeNull();
    expect(field('actions.0.request.topic')).not.toBeNull();
    expect(field('actions.0.request.path')).toBeNull();
    expect(field('events.0.topic')).not.toBeNull();
    expect(screen.getByText(/Insert them into the topic or message\./)).toBeInTheDocument();
  });

  it('sends the availability and the events', async () => {
    await start();
    type('name', 'Plug');
    await userEvent.click(screen.getByRole('switch', { name: /reports itself whether it is online/ }));
    type('availability.topic', 'plug/lwt');
    await press('Add event');
    type('events.0.name', 'Pressed');
    type('events.0.topic', 'plug/press');
    await press('Create device');
    await waitFor(() => expect(api.create).toHaveBeenCalled());
    expect(sent(api.create).body.definition).toMatchObject({
      availability: { topic: 'plug/lwt' },
      events: [{ key: 'pressed', topic: 'plug/press' }],
    });
  });
});

describe('a saved HTTP device', () => {
  beforeEach(() => {
    api.device = {
      data: {
        id: 'd-1',
        name: 'Plug',
        updatedAt: '1',
        storedSecrets: ['connections.0.login.password'],
        definition: {
          connections: [
            {
              id: 'http',
              baseUrl: 'http://192.168.1.20',
              login: { type: 'basic', username: 'admin', password: null },
            },
          ],
          states: [{ key: 'on', name: 'Is on', type: 'boolean', source: { connectionId: 'http', path: '/on' } }],
          actions: [
            {
              key: 'open',
              name: 'Open',
              request: { connectionId: 'http', method: 'POST', path: '/open' },
            },
          ],
        },
      },
    };
    show('/devices/http/d-1/edit');
  });

  it('is loaded over the HTTP route only, and has the name in its General card', () => {
    expect([...api.asked]).toEqual(['Http']);
    expect(field('name')).toHaveValue('Plug');
    expect(screen.queryByText('Events')).toBeNull();
    expect(screen.queryByText('Availability')).toBeNull();
  });

  it('keeps stored passwords unless they are replaced, and never shows them', async () => {
    expect(screen.getByText('Stored. It is never shown.')).toBeInTheDocument();
    await press('Save');
    await waitFor(() => expect(api.update).toHaveBeenCalled());
    expect(sent(api.update)).toMatchObject({
      kind: 'Http',
      path: { id: 'd-1' },
      body: { definition: { connections: [{ login: { password: null } }] } },
    });
  });

  it('asks for the password again when the API says that the address changed', async () => {
    api.update.mockRejectedValue(
      invalid({
        path: 'connections.0.login.password',
        message: 'The address changed. Enter this secret again, so it is not sent to another server unnoticed.',
      }),
    );
    await press('Save');
    await waitFor(() => expect(field('connections.0.login.password')).toBeInTheDocument());
    type('connections.0.login.password', 'secret');
    api.update.mockResolvedValue({ id: 'd-1' });
    await press('Save');
    await waitFor(() => expect(api.update).toHaveBeenCalledTimes(2));
    expect(sent(api.update, 1).body.definition.connections[0].login.password).toBe('secret');
  });

  it('tests the connection over the HTTP route', async () => {
    api.connection.mockResolvedValue({ works: true, reason: null, status: 200 });
    await press('Test connection');
    expect(await screen.findByText('The connection works.')).toBeInTheDocument();
    expect(api.connection.mock.calls[0][0].body).toMatchObject({ connectionId: 'http', deviceId: 'd-1' });
  });

  it('lists the flows that use an action before it is removed, by the provider http', async () => {
    await press('Remove action Open');
    const dialog = await screen.findByRole('alertdialog', { name: 'Remove the action Open?' });
    expect(api.askFlows).toHaveBeenCalledWith({
      path: { provider: 'http', deviceId: 'd-1' },
      query: { action: 'open' },
    });
    expect(within(dialog).getByRole('link', { name: 'Start (Laser)' })).toBeInTheDocument();
  });
});

describe('a saved MQTT device', () => {
  const mqtt = { topic: 'plug/x' };
  beforeEach(() => {
    api.device = {
      data: {
        id: 'd-1',
        name: 'Plug',
        updatedAt: '1',
        storedSecrets: [],
        definition: {
          serverId: 3,
          states: [{ key: 'on', name: 'Is on', type: 'boolean', source: mqtt }],
          events: [{ key: 'press', name: 'Pressed', ...mqtt }],
          actions: [
            {
              key: 'dim',
              name: 'Dim',
              request: { ...mqtt, payload: '{{args.level}}' },
              arguments: [{ key: 'level', name: 'Level', type: 'number', default: 50, unit: '%' }],
              sets: [{ state: 'on', value: true }],
            },
          ],
        },
      },
    };
    show('/devices/mqtt/d-1/edit');
  });

  it('is loaded over the MQTT route only, and has no fields of HTTP', () => {
    expect([...api.asked]).toEqual(['Mqtt']);
    expect(field('serverId')).not.toBeNull();
    expect(field('connections.0.baseUrl')).toBeNull();
    expect(screen.queryByText('Connection')).toBeNull();
  });

  it('keeps the key of a renamed state', async () => {
    await press('Is on');
    type('states.0.name', 'Switched on');
    await press('Save');
    await waitFor(() => expect(api.update).toHaveBeenCalled());
    expect(sent(api.update)).toMatchObject({ kind: 'Mqtt' });
    expect(sent(api.update).body.definition.states[0]).toMatchObject({ key: 'on', name: 'Switched on' });
  });

  it('lists the flows that use an action before it is removed', async () => {
    await press('Remove action Dim');
    const dialog = await screen.findByRole('alertdialog', { name: 'Remove the action Dim?' });
    expect(api.askFlows).toHaveBeenCalledWith({
      path: { provider: 'mqtt', deviceId: 'd-1' },
      query: { action: 'dim' },
    });
    expect(within(dialog).getByRole('link', { name: 'Start (Laser)' })).toBeInTheDocument();
    await userEvent.click(within(dialog).getByRole('button', { name: 'Remove' }));
    await waitFor(() => expect(screen.queryByRole('button', { name: 'Dim' })).toBeNull());
  });

  it('names the actions that set a state before it is removed, and saves none in its place', async () => {
    await press('Remove state Is on');
    const dialog = await screen.findByRole('alertdialog', { name: 'Remove the state Is on?' });
    expect(within(dialog).getByText(/Actions that set this state: Dim\./)).toBeInTheDocument();
    await userEvent.click(within(dialog).getByRole('button', { name: 'Remove' }));
    await press('Save');
    await waitFor(() => expect(api.update).toHaveBeenCalled());
    expect(sent(api.update).body.definition.actions[0].sets).toEqual([{ state: null, value: true, argument: null }]);
  });

  it('tests the connection', async () => {
    api.connection.mockResolvedValue({ works: false, reason: 'timeout', status: null });
    await press('Test connection');
    expect(await screen.findByText(/does not work: There was no answer in time/)).toBeInTheDocument();
    // The server is the one of the definition; an MQTT device has no connections.
    expect(api.connection.mock.calls[0][0].body).toMatchObject({ deviceId: 'd-1', definition: { serverId: 3 } });
    expect(api.connection.mock.calls[0][0].body).not.toHaveProperty('connectionId');
  });

  it('shows a server that the API does not accept at the server field, named once', async () => {
    api.update.mockRejectedValue(invalid({ path: 'serverId', message: 'This server does not exist.' }));
    await press('Save');
    expect(await screen.findByText('MQTT server: This server does not exist.')).toBeInTheDocument();
    expect(within(field('serverId') as HTMLElement).getByText('This server does not exist.')).toBeInTheDocument();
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
    // The person was asked: a lock's action would be refused without it.
    expect(api.action).toHaveBeenCalledWith({ body: expect.objectContaining({ confirmed: true }) });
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

  it('says why there is no server to choose, and tries again when the servers could not be loaded', async () => {
    cleanup();
    api.servers = { data: [] };
    show('/devices/mqtt/d-1/edit');
    // The link to the servers is only for who may open them; WithMqttServers.test covers it.
    expect(screen.getByText(/An MQTT device talks over one of your MQTT servers/)).toBeInTheDocument();
    cleanup();
    const refetch = vi.fn();
    api.servers = { isError: true, refetch };
    show('/devices/mqtt/d-1/edit');
    expect(screen.getByText('The MQTT servers could not be loaded')).toBeInTheDocument();
    await press('Try again');
    expect(refetch).toHaveBeenCalledOnce();
  });
});

it('says that a device to edit does not exist', () => {
  api.device = { error: new ApiError({} as never, { status: 404 } as never, 'Not Found') };
  show('/devices/http/d-1/edit');
  expect(screen.getByText('The device could not be loaded')).toBeInTheDocument();
});
