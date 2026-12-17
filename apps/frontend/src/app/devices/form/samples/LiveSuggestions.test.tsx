import '@testing-library/jest-dom/vitest';
import { act, cleanup, configure, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { createMemoryRouter, RouterProvider } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { EditDevicePage } from '../EditDevicePage';

// Coverage instrumentation plus parallel nx tasks make renders slow.
configure({ asyncUtilTimeout: 10_000 });

interface LiveOptions {
  mqttServerId: number;
  filter: string;
  enabled?: boolean;
  onUpdate: (event: unknown) => void;
  onUnavailable?: () => void;
}

const api = vi.hoisted(() => ({ device: {} as object, granted: true }));
// Tracks subscriptions like the live-updates client does: one per effect run, released in its cleanup.
const live = vi.hoisted(() => ({
  active: new Map<string, { current: LiveOptions }>(),
  opened: [] as string[],
}));
vi.mock('../../../../utils/live-updates', async () => {
  const { useEffect, useRef } = await import('react');
  return {
    useLiveUpdates: (options: LiveOptions) => {
      const latest = useRef(options);
      latest.current = options;
      const { mqttServerId, filter, enabled = true } = options;
      useEffect(() => {
        if (!enabled) return undefined;
        const key = `${mqttServerId}:${filter}`;
        live.active.set(key, latest);
        live.opened.push(key);
        return () => {
          live.active.delete(key);
        };
      }, [mqttServerId, filter, enabled]);
      return { abort: () => undefined, owner: null };
    },
  };
});
vi.mock('../../../../hooks/useAuth', () => ({ useAuth: () => ({ hasPermission: () => api.granted }) }));
vi.mock('@attraccess/react-query-client', async (original) => ({
  ...(await original<typeof import('@attraccess/react-query-client')>()),
  useMqttServersGetAll: () => ({
    data: [
      { id: 3, name: 'Broker' },
      { id: 4, name: 'Lab broker' },
    ],
  }),
  useCustomDevicesGetOneById: () => api.device,
}));
vi.mock('../../../../components/toastProvider', () => ({
  useToastMessage: () => ({ success: vi.fn(), error: vi.fn() }),
}));

const base64 = (text: string) => btoa(String.fromCharCode(...new TextEncoder().encode(text)));
let clock = 0;
function emit(serverId: number, messages: [topic: string, payload: string][]) {
  const subscription = live.active.get(`${serverId}:#`);
  if (!subscription) throw new Error(`no subscription on server ${serverId}`);
  act(() =>
    subscription.current.onUpdate({
      eventType: 'messages',
      dropped: 0,
      messages: messages.map(([topic, payload]) => ({
        topic,
        payload: base64(payload),
        size: payload.length,
        truncated: false,
        receivedAt: ++clock,
      })),
    }),
  );
}

const field = (path: string) => document.querySelector(`[data-cy="device-field-${path}"]`) as HTMLInputElement;
const press = (name: string | RegExp) => userEvent.click(screen.getByRole('button', { name }));
const options = () => screen.queryAllByRole('option').map((option) => option.textContent);

function show(connections: object[], withItems = true, actions: object[] = []) {
  api.device = {
    data: {
      id: 'd-1',
      name: 'Plug',
      storedSecrets: [],
      definition: {
        connections,
        states: withItems
          ? [
              {
                key: 'power',
                name: 'Power',
                type: 'boolean',
                source: { kind: 'mqtt', connectionId: 'mqtt', topic: 'stat/plug1/POWER' },
              },
            ]
          : [],
        events: withItems ? [{ key: 'press', name: 'Pressed', connectionId: 'mqtt', topic: 'z2m/remote/+' }] : [],
        actions,
      },
    },
  };
  const router = createMemoryRouter([{ path: '/devices/custom/:deviceId/edit', element: <EditDevicePage /> }], {
    initialEntries: ['/devices/custom/d-1/edit'],
  });
  render(
    <QueryClientProvider client={new QueryClient()}>
      <RouterProvider router={router} />
    </QueryClientProvider>,
  );
}

const MQTT = { id: 'mqtt', kind: 'mqtt', serverId: 3 };

beforeEach(() => {
  api.granted = true;
  live.active.clear();
  live.opened = [];
});
afterEach(cleanup);

describe('listening', () => {
  it('subscribes to all topics once per server, however many connections and fields use it', async () => {
    show([MQTT, { id: 'mqtt_2', kind: 'mqtt', serverId: 3 }, { id: 'lab', kind: 'mqtt', serverId: 4 }]);
    await screen.findByRole('button', { name: 'Power' });
    expect([...live.active.keys()].sort()).toEqual(['3:#', '4:#']);
    expect(live.opened).toHaveLength(2);
  });

  it('does not listen without the permission or without an MQTT server', async () => {
    api.granted = false;
    show([MQTT]);
    await screen.findByRole('button', { name: 'Power' });
    expect(live.opened).toEqual([]);
    cleanup();
    api.granted = true;
    show([{ id: 'http', kind: 'http', baseUrl: 'http://192.168.1.20', login: { type: 'none' } }], false);
    await screen.findByRole('button', { name: 'HTTP: http://192.168.1.20' });
    expect(live.opened).toEqual([]);
  });

  it('stops while the tab is hidden and when the server changes', async () => {
    show([MQTT]);
    await screen.findByRole('button', { name: 'Power' });
    const visibility = vi.spyOn(document, 'visibilityState', 'get').mockReturnValue('hidden');
    act(() => {
      document.dispatchEvent(new Event('visibilitychange'));
    });
    expect(live.active.size).toBe(0);
    visibility.mockReturnValue('visible');
    act(() => {
      document.dispatchEvent(new Event('visibilitychange'));
    });
    expect([...live.active.keys()]).toEqual(['3:#']);
    visibility.mockRestore();

    await press('MQTT: Broker');
    await userEvent.click(within(field('connections.0.serverId')).getByRole('button'));
    await userEvent.click(await screen.findByRole('option', { name: 'Lab broker' }));
    expect([...live.active.keys()]).toEqual(['4:#']);
  });

  it('shows what it hears in the connection, and can be paused and tried again', async () => {
    show([MQTT]);
    await press('MQTT: Broker');
    const line = screen.getByText(/Listening for messages on Broker/);
    expect(line).toHaveTextContent('Listening for messages on Broker · No messages yet');
    emit(3, [
      ['stat/plug1/POWER', 'ON'],
      ['tele/plug1/SENSOR', '{}'],
    ]);
    expect(line).toHaveTextContent('Listening for messages on Broker · 2 topics seen');

    await press('Pause listening on Broker');
    expect(live.active.size).toBe(0);
    expect(screen.getByText(/Paused listening/)).toHaveTextContent('· 2 topics seen');
    await press('Resume listening on Broker');
    expect(live.active.size).toBe(1);
    // What was heard before the pause is kept.
    expect(line).toHaveTextContent('Listening for messages on Broker · 2 topics seen');

    act(() => live.active.get('3:#')?.current.onUnavailable?.());
    expect(screen.getByRole('status')).toHaveTextContent('Suggestions from live messages are not available right now.');
    const opened = live.opened.length;
    await press('Try again to listen on Broker');
    expect(live.opened).toHaveLength(opened + 1);
    expect(screen.getByText(/Listening for messages on Broker/)).toHaveTextContent('· 2 topics seen');
    // The same button stays, so the focus does not get lost.
    expect(screen.getByRole('button', { name: 'Pause listening on Broker' })).toHaveFocus();
  });
});

describe('the fields', () => {
  it('offer the topics seen, filtered by what is typed, and keep any other text', async () => {
    show([MQTT]);
    await press('Power');
    emit(3, [
      ['tele/plug1/SENSOR', '{"ENERGY":{"Power":12.4}}'],
      ['stat/plug1/POWER', 'ON'],
      ['zigbee2mqtt/remote', '{"action":"single"}'],
    ]);
    const topic = field('states.0.source.topic');
    await userEvent.clear(topic);
    await userEvent.type(topic, 'plug');
    await waitFor(() => expect(options()).toEqual(['stat/plug1/POWER', 'tele/plug1/SENSOR']));
    // Named once by the field, not "…: Topic Topic".
    expect(screen.getByRole('listbox', { name: 'Seen on the MQTT server: Topic' })).toBeInTheDocument();
    await userEvent.click(screen.getByRole('option', { name: 'tele/plug1/SENSOR' }));
    expect(topic).toHaveValue('tele/plug1/SENSOR');
    // A pick closes the list instead of showing every topic over the fields below.
    await waitFor(() => expect(screen.queryByRole('listbox')).toBeNull());
    // ArrowDown opens a closed list on its first suggestion, which Enter takes.
    await userEvent.clear(topic);
    await userEvent.type(topic, 'stat{Escape}');
    await waitFor(() => expect(screen.queryByRole('listbox')).toBeNull());
    expect(topic).toHaveValue('stat');
    await userEvent.keyboard('{ArrowDown}');
    await waitFor(() => expect(options()).toEqual(['stat/plug1/POWER']));
    await userEvent.keyboard('{Enter}');
    expect(topic).toHaveValue('stat/plug1/POWER');
    await waitFor(() => expect(screen.queryByRole('listbox')).toBeNull());

    await userEvent.clear(topic);
    await userEvent.type(topic, 'my/own/topic{Enter}');
    fireEvent.blur(topic);
    expect(topic).toHaveValue('my/own/topic');
  });

  it('offer the paths of the JSON messages on the topic, with a value each, and the values at a path', async () => {
    show([MQTT]);
    await press('Power');
    emit(3, [['tele/plug1/SENSOR', '{"Time":"2026-12-17T10:00:00","ENERGY":{"Power":12.4,"Today":0.31}}']]);
    fireEvent.change(field('states.0.source.topic'), { target: { value: 'tele/plug1/SENSOR' } });
    await userEvent.click(field('states.0.path'));
    await waitFor(() => expect(options()).toEqual(['Time2026-12-17T10:00:00', 'ENERGY.Power12.4', 'ENERGY.Today0.31']));
    await userEvent.click(screen.getByRole('option', { name: /ENERGY\.Power/ }));
    expect(field('states.0.path')).toHaveValue('ENERGY.Power');
  });

  it('offer the values of an event with wildcards, and nothing where nothing was heard', async () => {
    show([MQTT]);
    await press('Pressed');
    await userEvent.click(screen.getByRole('switch', { name: 'Only messages with a certain value count' }));
    await userEvent.click(field('events.0.match.value'));
    expect(screen.queryByRole('listbox')).toBeNull();
    emit(3, [
      ['z2m/remote/a', '{"action":"single"}'],
      ['z2m/remote/b', '{"action":"hold"}'],
    ]);
    fireEvent.change(field('events.0.topic'), { target: { value: 'z2m/remote/+' } });
    fireEvent.change(field('events.0.match.path'), { target: { value: 'action' } });
    await userEvent.click(field('events.0.match.value'));
    await waitFor(() => expect(options()).toEqual(['hold', 'single']));
  });

  it('suggest only what the server of their own connection sent', async () => {
    show([MQTT, { id: 'lab', kind: 'mqtt', serverId: 4 }]);
    await press('Power');
    emit(4, [['lab/only', 'x']]);
    const topic = field('states.0.source.topic');
    await userEvent.clear(topic);
    await userEvent.type(topic, 'o');
    expect(screen.queryByRole('listbox')).toBeNull();
    emit(3, [['broker/only', 'x']]);
    await userEvent.type(topic, 'n');
    await waitFor(() => expect(options()).toEqual(['broker/only']));
  });

  it('keep what was typed when Enter or Tab is pressed while the pointer only rests on a suggestion', async () => {
    show([MQTT]);
    await press('Power');
    emit(3, [['stat/plug1/POWER', 'ON']]);
    const topic = field('states.0.source.topic');
    for (const key of ['{Enter}', '{Tab}']) {
      fireEvent.change(topic, { target: { value: 'stat/plug' } });
      // Clicked into, the field opens its list, and a suggestion under the pointer gets the focus.
      await userEvent.click(field('states.0.name'));
      await userEvent.click(topic);
      const option = await screen.findByRole('option', { name: 'stat/plug1/POWER' });
      await userEvent.hover(option);
      await waitFor(() => expect(topic).toHaveAttribute('aria-activedescendant', option.id));
      await userEvent.keyboard(key);
      expect(topic).toHaveValue('stat/plug');
    }
  });

  it('fill in an action: an input at the cursor of a topic with suggestions, and a recent message', async () => {
    show([MQTT], false, [
      {
        key: 'switch',
        name: 'Switch',
        request: { kind: 'mqtt', connectionId: 'mqtt', topic: 'cmnd/plug1/POWER', payload: '' },
        arguments: [{ key: 'level', name: 'Level', type: 'number' }],
      },
    ]);
    await press('Switch');
    emit(3, [
      ['cmnd/plug1/POWER', 'ON'],
      ['cmnd/plug1/POWER', 'OFF'],
    ]);
    await userEvent.click(await screen.findByRole('button', { name: 'Use message OFF' }));
    expect(field('actions.0.request.payload')).toHaveValue('OFF');

    const topic = field('actions.0.request.topic');
    topic.setSelectionRange(5, 5);
    await press('Insert input: Topic');
    await userEvent.click(await screen.findByRole('menuitem', { name: 'Level' }));
    expect(topic).toHaveValue('cmnd/{{args.level}}plug1/POWER');
  });
});
