import '@testing-library/jest-dom/vitest';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { createMemoryRouter, RouterProvider } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi, type Mock } from 'vitest';
import { AddMqttDevice } from './AddMqttDevice';

const api = vi.hoisted(() => ({
  servers: [] as object[] | undefined,
  retry: vi.fn(),
  answer: {} as object,
  discover: vi.fn(),
  create: vi.fn(),
  permissions: [] as string[],
}));
vi.mock('@attraccess/react-query-client', async (original) => ({
  ...(await original<typeof import('@attraccess/react-query-client')>()),
  useMqttServersGetAll: () => ({ data: api.servers, isError: !api.servers, refetch: api.retry }),
  useMqttDevicesDiscover: () => ({ mutate: api.discover, ...api.answer }),
  useMqttDevicesCreateOne: () => ({ mutateAsync: api.create }),
}));
// The form listens for MQTT messages only with resources.update; LiveSuggestions.test covers that.
vi.mock('../../../hooks/useAuth', () => ({
  useAuth: () => ({ hasPermission: (permission: string) => api.permissions.includes(permission) }),
}));
vi.mock('../../../components/toastProvider', () => ({
  useToastMessage: () => ({ success: vi.fn(), error: vi.fn() }),
}));

const text = (en: string) => ({ en, de: en });
const found = (name: string, serverId: number, serverName: string, patch: object = {}) => ({
  discoveryId: `${serverId}:${name}`,
  serverId,
  serverName,
  name,
  model: 'Maker',
  definition: { type: 'plug', states: [{}], events: [], actions: [{}, {}] },
  unsupported: [],
  notes: [],
  alreadyAdded: [],
  ...patch,
});
const answer = (devices: object[], servers: object[] = [], reason: string | null = null) => ({
  data: { devices, servers, reason },
});
const BROKER = { id: 1, name: 'Broker', problem: null };
const GARAGE = { id: 2, name: 'Garage', problem: null };

let onAdded: Mock<(deviceId: string) => void>;
let onCancel: Mock<() => void>;
const show = () => {
  const router = createMemoryRouter([{ path: '*', element: <AddMqttDevice onAdded={onAdded} onCancel={onCancel} /> }]);
  render(
    <QueryClientProvider client={new QueryClient()}>
      <RouterProvider router={router} />
    </QueryClientProvider>,
  );
};
const press = (name: string | RegExp) => userEvent.click(screen.getByRole('button', { name }));
const cy = (name: string) => document.querySelector(`[data-cy="${name}"]`) as HTMLElement;

beforeEach(() => {
  api.servers = [
    { id: 1, name: 'Broker' },
    { id: 2, name: 'Garage' },
  ];
  api.answer = answer([], [BROKER, GARAGE]);
  api.discover.mockReset();
  api.create.mockReset();
  api.create.mockResolvedValue({ id: 'new-id' });
  api.permissions = [];
  onAdded = vi.fn();
  onCancel = vi.fn();
});
afterEach(cleanup);

describe('found on the MQTT servers', () => {
  it('searches all servers at once when it opens, without asking for a server', () => {
    show();
    expect(api.discover).toHaveBeenCalledOnce();
    expect(api.discover).toHaveBeenCalledWith({ body: { prefix: 'homeassistant', language: 'en' } });
    expect(screen.getByText('Found on your MQTT servers')).toBeInTheDocument();
    expect(cy('device-server-select')).toBeNull();
  });

  it('lists the devices of every server in one list, each with its server and type', () => {
    api.answer = answer(
      [found('Plug', 1, 'Broker'), found('Lamp', 2, 'Garage', { model: 'Tasmota', definition: { type: 'light' } })],
      [BROKER, GARAGE],
    );
    show();
    expect(screen.getByText('2 devices found')).toBeInTheDocument();
    const [plug, lamp] = Array.from(document.querySelectorAll<HTMLElement>('[data-cy="device-found"]'));
    expect(within(plug).getByText('Plug')).toBeInTheDocument();
    expect(within(plug).getByText('on Broker')).toBeInTheDocument();
    expect(within(plug).getByText('Maker · Plug or switch')).toBeInTheDocument();
    expect(within(lamp).getByText('Lamp')).toBeInTheDocument();
    expect(within(lamp).getByText('on Garage')).toBeInTheDocument();
    expect(within(lamp).getByText('Tasmota · Light')).toBeInTheDocument();
    expect(screen.queryByText(/not connected/)).toBeNull();
  });

  it('tells two devices of the same name apart by their own ID, without the server', () => {
    api.answer = answer(
      [
        found('Plug', 1, 'Broker', { discoveryId: '1:tasmota_A1B2C3' }),
        found('Plug', 1, 'Broker', { discoveryId: '1:tasmota_D4E5F6' }),
      ],
      [BROKER],
    );
    show();
    const ids = Array.from(document.querySelectorAll('[data-cy="device-found-id"]')).map((id) => id.textContent);
    expect(ids).toEqual(['ID tasmota_A1B2C3', 'ID tasmota_D4E5F6']);
  });

  it('keeps listing the devices of the other servers when one server fails', () => {
    api.answer = answer(
      [found('Plug', 1, 'Broker')],
      [BROKER, { ...GARAGE, problem: 'broker_disconnected' }, { id: 3, name: 'Cellar', problem: 'search_failed' }],
    );
    show();
    expect(screen.getByText('Plug')).toBeInTheDocument();
    expect(screen.getByText('Garage: not connected')).toBeInTheDocument();
    expect(screen.getByText('Cellar: the search failed')).toBeInTheDocument();
  });

  it('asks for a name, then adds the device and tells which one it is', async () => {
    api.answer = answer([found('Plug', 1, 'Broker')], [BROKER, GARAGE]);
    show();
    await press('Add Plug');
    const dialog = await screen.findByRole('dialog', { name: 'Add this device' });
    const name = within(dialog).getByRole('textbox', { name: /Name/ });
    expect(name).toHaveValue('Plug');
    fireEvent.change(name, { target: { value: 'Kitchen plug' } });
    await userEvent.click(within(dialog).getByRole('button', { name: 'Add device' }));
    await waitFor(() => expect(onAdded).toHaveBeenCalledWith('new-id'));
    expect(api.create).toHaveBeenCalledWith({
      body: { name: 'Kitchen plug', definition: expect.objectContaining({ type: 'plug' }) },
    });
  });

  it('says why a device could not be added, and stays on the list', async () => {
    api.answer = answer([found('Plug', 1, 'Broker')], [BROKER]);
    api.create.mockRejectedValue(new Error('offline'));
    show();
    await press('Add Plug');
    await userEvent.click(
      within(await screen.findByRole('dialog', { name: 'Add this device' })).getByRole('button', {
        name: 'Add device',
      }),
    );
    expect(await screen.findByText('Plug: offline')).toBeInTheDocument();
    expect(onAdded).not.toHaveBeenCalled();
  });

  it('offers no add button for a device of which nothing is supported', () => {
    api.answer = answer(
      [
        found('Camera', 1, 'Broker', {
          definition: null,
          unsupported: [{ name: 'Picture', component: 'camera', reason: text('No pictures') }],
          alreadyAdded: [{ id: 'old', name: 'Old camera' }],
        }),
      ],
      [BROKER],
    );
    show();
    expect(screen.getByText('Nothing of this device is supported.')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Add Camera' })).toBeNull();
    expect(screen.getByRole('link', { name: 'Old camera' })).toHaveAttribute('href', '/devices/mqtt/old');
  });

  it('searches again, and checks the prefix first', async () => {
    show();
    api.discover.mockClear();
    await press('Search again');
    expect(api.discover).toHaveBeenCalledWith({ body: { prefix: 'homeassistant', language: 'en' } });
    await press('Advanced');
    await userEvent.type(screen.getByRole('textbox', { name: 'Topic prefix' }), '/#');
    expect(screen.getByText(/Enter a topic without \+ and #/)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Search again' })).toBeDisabled();
  });

  it('says why there is nothing to choose from', () => {
    api.answer = answer([], [BROKER], 'broker_disconnected');
    show();
    expect(screen.getByText(/The MQTT server is not connected/)).toBeInTheDocument();
    cleanup();
    api.answer = answer([], [BROKER]);
    show();
    expect(screen.getByText('No devices were found')).toBeInTheDocument();
    cleanup();
    api.answer = { error: new Error('offline') };
    show();
    expect(screen.getByText('offline')).toBeInTheDocument();
  });

  it('can be left from the list of found devices', async () => {
    show();
    await press('Cancel');
    expect(onCancel).toHaveBeenCalledOnce();
  });

  it('explains that a server is needed when there is none, and tries again when they could not be loaded', async () => {
    api.servers = [];
    api.permissions = ['resources.update'];
    show();
    expect(screen.getByText(/An MQTT device talks over one of your MQTT servers, and there is none yet/)).toBeVisible();
    expect(screen.getByRole('link', { name: 'Add an MQTT server' })).toHaveAttribute('href', '/devices/mqtt/servers');
    expect(api.discover).not.toHaveBeenCalled();
    expect(screen.queryByRole('button', { name: 'My device is not listed' })).toBeNull();
    cleanup();
    api.servers = undefined;
    show();
    await press('Try again');
    expect(api.retry).toHaveBeenCalledOnce();
  });
});

describe('a device that is not listed', () => {
  const template = async () => {
    await press('My device is not listed');
    await press('Tasmota plug (MQTT)');
  };

  it('offers the templates of MQTT devices, and nothing of HTTP', async () => {
    show();
    await press('My device is not listed');
    for (const name of [
      'Tasmota plug (MQTT)',
      'Zigbee2MQTT plug',
      'Zigbee2MQTT sensor',
      'ESPHome over MQTT',
      'Switch (MQTT)',
    ]) {
      expect(screen.getByRole('button', { name })).toBeInTheDocument();
    }
    expect(screen.queryByRole('button', { name: 'Switch (HTTP)' })).toBeNull();
    expect(screen.getByRole('button', { name: 'Start empty' })).toBeInTheDocument();
  });

  it('does not ask for the server when there is only one, also for a template', async () => {
    api.servers = [{ id: 1, name: 'Broker' }];
    show();
    await template();
    expect(cy('device-server-select')).toBeNull();
    fireEvent.change(cy('device-template-topic'), { target: { value: 'tasmota_1' } });
    await press('Continue');
    expect(screen.getByRole('button', { name: 'Power' })).toBeInTheDocument();
    await press('Create device');
    await waitFor(() => expect(onAdded).toHaveBeenCalledWith('new-id'));
    expect(api.create.mock.calls[0][0].body.definition).toMatchObject({ serverId: 1 });
  });

  it('asks for the server of a template when there are several', async () => {
    show();
    await template();
    await userEvent.click(cy('device-server-select').querySelector('button') as HTMLElement);
    await userEvent.click(await screen.findByRole('option', { name: 'Garage' }));
    fireEvent.change(cy('device-template-topic'), { target: { value: 'tasmota_1' } });
    await press('Continue');
    await press('Create device');
    await waitFor(() => expect(onAdded).toHaveBeenCalledWith('new-id'));
    expect(api.create.mock.calls[0][0].body.definition).toMatchObject({ serverId: 2 });
  });

  it('asks for what a template needs and nothing else', async () => {
    api.servers = [{ id: 1, name: 'Broker' }];
    show();
    await template();
    await press('Continue');
    expect(screen.getAllByText('Fill this in')).toHaveLength(1);
  });

  it('asks for the server of an empty device when there are several, and starts without when there is one', async () => {
    show();
    await press('My device is not listed');
    await press('Start empty');
    expect(screen.getByRole('button', { name: 'Continue' })).toBeDisabled();
    await userEvent.click(cy('device-server-select').querySelector('button') as HTMLElement);
    await userEvent.click(await screen.findByRole('option', { name: 'Broker' }));
    await press('Continue');
    expect(cy('device-form')).toBeInTheDocument();
    cleanup();

    api.servers = [{ id: 1, name: 'Broker' }];
    show();
    await press('My device is not listed');
    await press('Start empty');
    expect(cy('device-server-select')).toBeNull();
    expect(cy('device-form')).toBeInTheDocument();
  });

  it('adds an empty device that was defined', async () => {
    api.servers = [{ id: 1, name: 'Broker' }];
    show();
    await press('My device is not listed');
    await press('Start empty');
    fireEvent.change(cy('device-field-name').querySelector('input') ?? cy('device-field-name'), {
      target: { value: 'Plug' },
    });
    await press('Create device');
    await waitFor(() => expect(onAdded).toHaveBeenCalledWith('new-id'));
    expect(api.create.mock.calls[0][0].body).toMatchObject({
      name: 'Plug',
      definition: { serverId: 1 },
    });
  });

  it('goes back to the found devices without searching every server again, or is left from there', async () => {
    api.answer = answer([found('Plug', 1, 'Broker')], [BROKER]);
    show();
    await press('My device is not listed');
    expect(screen.queryByRole('button', { name: 'Add Plug' })).toBeNull();
    await press('Cancel');
    expect(onCancel).toHaveBeenCalledOnce();
    await press('Back');
    expect(screen.getByRole('heading', { name: 'Found on your MQTT servers' })).toBeVisible();
    expect(screen.getByRole('button', { name: 'Add Plug' })).toBeInTheDocument();
    expect(api.discover).toHaveBeenCalledOnce();
  });
});
