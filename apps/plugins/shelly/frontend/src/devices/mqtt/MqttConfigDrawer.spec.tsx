// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest';
import { act, cleanup, render, renderHook, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, onTestFinished, vi } from 'vitest';
import {
  configureMqtt,
  getMqttProvisioning,
  getMqttState,
  listMqttServers,
  type AttraccessMqttServer,
  type ShellyDevice,
  type ShellyMqttState,
} from '../../api';
import { MqttConfigDrawer } from './MqttConfigDrawer';
import { isLikelyUnreachableHost, toMqttConfigInput, initialMqttFormValues } from './mqttForm';
import { MQTT_POLL_INTERVAL_MS, MQTT_POLL_TIMEOUT_MS, useMqttConnectionPoll } from './useMqttConnectionPoll';

vi.mock('../../api', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../api')>()),
  getMqttState: vi.fn(),
  configureMqtt: vi.fn(),
  getMqttProvisioning: vi.fn(),
  listMqttServers: vi.fn(),
}));

// Vitest runs without globals here, so testing-library's auto-cleanup is off.
afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.resetAllMocks();
});

const device: ShellyDevice = {
  hardwareId: 'A0B1C2D3E4F5',
  id: 4,
  name: 'Workshop Pro 1',
  ipAddress: '192.168.1.40',
  generation: 2,
  model: 'SPSW-001XE16EU',
  authState: 'none',
  adminPasswordState: 'missing',
  lastProbeAt: null,
  lastProbeError: null,
  createdAt: '2026-12-01',
  updatedAt: '2026-12-01',
};

function mqttState(overrides: Partial<ShellyMqttState> = {}): ShellyMqttState {
  return {
    generation: 2,
    zigbeeMode: false,
    enabled: true,
    host: '192.168.1.5',
    port: 1883,
    tls: 'off',
    username: 'pro1',
    clientId: 'shellypro1-aabbcc',
    topicPrefix: 'shellypro1-aabbcc',
    connected: false,
    provisioned: null,
    provisioningUsername: 'shelly-shellypro1-aabbcc',
    ...overrides,
  };
}

// The host list carries more fields (incl. the server's own username); none but host/port/TLS may be copied.
const servers = [
  {
    id: 2,
    name: 'Lab broker',
    host: 'rabbitmq',
    port: 8883,
    useTls: true,
    tlsInsecure: false,
    username: 'attraccess-service',
  } as AttraccessMqttServer,
];

beforeEach(() => {
  vi.mocked(listMqttServers).mockResolvedValue(servers);
  vi.mocked(getMqttProvisioning).mockResolvedValue({ available: true, providerName: 'RabbitMQ' });
});

function renderDrawer(state: ShellyMqttState, target: ShellyDevice = device) {
  vi.mocked(getMqttState).mockResolvedValue(state);
  return render(<MqttConfigDrawer device={target} onOpenChange={() => undefined} onFailed={() => undefined} />);
}

const input = (dataCy: string) => document.querySelector(`[data-cy="${dataCy}"]`) as HTMLInputElement;

async function chooseServer(user: ReturnType<typeof userEvent.setup>) {
  const trigger = within(document.querySelector('[data-cy="shelly-mqtt-prefill"]') as HTMLElement).getByRole('button');
  await user.click(trigger);
  await user.click(await screen.findByRole('option', { name: /Lab broker/ }));
}

describe('MqttConfigDrawer', () => {
  it('scrolls the save outcome into view, since the form is usually scrolled past it', async () => {
    const user = userEvent.setup();
    const scrollIntoView = vi.fn();
    const original = Element.prototype.scrollIntoView;
    Element.prototype.scrollIntoView = scrollIntoView;
    onTestFinished(() => {
      Element.prototype.scrollIntoView = original;
    });
    vi.mocked(configureMqtt).mockRejectedValue(new Error('credentials.password is required when the username changes'));
    renderDrawer(mqttState());
    await screen.findByText('Not connected');
    expect(scrollIntoView).not.toHaveBeenCalled();

    await user.click(screen.getByRole('button', { name: /Save and restart/ }));

    expect(await screen.findByText('credentials.password is required when the username changes')).toBeInTheDocument();
    expect(scrollIntoView).toHaveBeenCalledWith({ block: 'start', behavior: 'smooth' });
  });

  it('titles a failed read as such, not as a failed save', async () => {
    vi.mocked(getMqttState).mockRejectedValue(new Error('the device could not be reached'));
    render(<MqttConfigDrawer device={device} onOpenChange={() => undefined} onFailed={() => undefined} />);

    expect(await screen.findByText('MQTT settings could not be read')).toBeInTheDocument();
    expect(screen.queryByText('MQTT settings could not be saved')).not.toBeInTheDocument();
  });

  it('lists the Attraccess servers by name', async () => {
    const user = userEvent.setup();
    vi.mocked(listMqttServers).mockResolvedValue([
      { ...servers[0], id: 3, name: 'Zone broker' },
      { ...servers[0], id: 1, name: 'Attic broker' },
    ]);
    renderDrawer(mqttState());
    await screen.findByText('Not connected');

    await user.click(
      within(document.querySelector('[data-cy="shelly-mqtt-prefill"]') as HTMLElement).getByRole('button'),
    );

    const options = await screen.findAllByRole('option');
    expect(options.map((option) => option.textContent)).toEqual([
      expect.stringContaining('Attic broker'),
      expect.stringContaining('Zone broker'),
    ]);
  });

  it('shows the device settings and its connection state', async () => {
    renderDrawer(mqttState({ connected: true }));

    expect(await screen.findByText('Connected')).toBeInTheDocument();
    expect(input('shelly-mqtt-host')).toHaveValue('192.168.1.5');
    expect(input('shelly-mqtt-port')).toHaveValue('1883');
    expect(input('shelly-mqtt-username')).toHaveValue('pro1');
    expect(input('shelly-mqtt-client-id')).toHaveValue('shellypro1-aabbcc');
    expect(input('shelly-mqtt-topic-prefix')).toHaveValue('shellypro1-aabbcc');
    expect(screen.getByText('The device restarts')).toBeInTheDocument();
  });

  it('prefills only host, port and TLS from an Attraccess server, and keeps every field editable', async () => {
    const user = userEvent.setup();
    vi.mocked(configureMqtt).mockResolvedValue({ ...mqttState(), revokeFailed: null, restartUnconfirmed: false });
    renderDrawer(mqttState());
    await screen.findByText('Not connected');

    await chooseServer(user);

    expect(input('shelly-mqtt-host')).toHaveValue('rabbitmq');
    expect(input('shelly-mqtt-port')).toHaveValue('8883');
    expect(input('shelly-mqtt-username')).toHaveValue('pro1');
    expect(screen.getByText(/The device must reach this address from its own network/)).toBeInTheDocument();

    await user.clear(input('shelly-mqtt-host'));
    await user.type(input('shelly-mqtt-host'), '192.168.1.5');
    await user.click(screen.getByRole('button', { name: /Save and restart/ }));

    expect(configureMqtt).toHaveBeenCalledWith(4, {
      enabled: true,
      host: '192.168.1.5',
      port: 8883,
      tls: 'verify',
      clientId: undefined,
      topicPrefix: undefined,
      credentials: { mode: 'manual', username: 'pro1', password: undefined },
    });
    expect(JSON.stringify(vi.mocked(configureMqtt).mock.calls)).not.toContain('attraccess-service');
  });

  it('offers automatic credentials only for a server with a provider', async () => {
    const user = userEvent.setup();
    vi.mocked(getMqttProvisioning).mockResolvedValue({ available: false, providerName: null });
    renderDrawer(mqttState());
    await screen.findByText('Not connected');

    const auto = () => screen.getByRole('radio', { name: /Create broker user automatically/ });
    expect(auto()).toBeDisabled();
    expect(screen.getByText('Choose an Attraccess MQTT server above first.')).toBeInTheDocument();

    await chooseServer(user);
    expect(await screen.findByText('This server cannot create broker users automatically.')).toBeInTheDocument();
    expect(auto()).toBeDisabled();
    expect(getMqttProvisioning).toHaveBeenCalledWith(2);
  });

  it('sends automatic credentials for the selected server and shows the generated username', async () => {
    const user = userEvent.setup();
    vi.mocked(configureMqtt).mockResolvedValue({ ...mqttState(), revokeFailed: null, restartUnconfirmed: false });
    renderDrawer(mqttState());
    await screen.findByText('Not connected');

    await chooseServer(user);
    await screen.findByText('Uses RabbitMQ.');
    await user.click(screen.getByRole('radio', { name: /Create broker user automatically/ }));

    expect(input('shelly-mqtt-generated-username')).toHaveTextContent('shelly-shellypro1-aabbcc');
    expect(input('shelly-mqtt-password')).toBeNull();
    await user.click(screen.getByRole('button', { name: /Save and restart/ }));
    expect(vi.mocked(configureMqtt).mock.calls[0][1].credentials).toEqual({ mode: 'provision', mqttServerId: 2 });
  });

  it('hides TLS and the topic prefix on Gen1, without the Shelly Cloud warning once MQTT is on', async () => {
    renderDrawer(mqttState({ generation: 1, topicPrefix: null }), { ...device, generation: 1 });
    await screen.findByText('Not connected');

    expect(screen.getByText('TLS: not supported by Gen1 devices.')).toBeInTheDocument();
    expect(document.querySelector('[data-cy="shelly-mqtt-tls"]')).toBeNull();
    expect(input('shelly-mqtt-topic-prefix')).toBeNull();
    expect(screen.queryByText('Enabling MQTT on a Gen1 device turns off Shelly Cloud on that device.')).toBeNull();
  });

  it('warns on Gen1 that the port of a TLS server is most likely wrong', async () => {
    const user = userEvent.setup();
    renderDrawer(mqttState({ generation: 1, topicPrefix: null }), { ...device, generation: 1 });
    await screen.findByText('Not connected');

    await chooseServer(user);

    expect(screen.getByText('This server uses TLS')).toBeInTheDocument();
    expect(input('shelly-mqtt-port')).toHaveValue('8883');
  });

  it('opens a device with MQTT off ready to turn it on, even with a reported default server', async () => {
    renderDrawer(mqttState({ generation: 1, enabled: false, host: '192.168.33.3', topicPrefix: null }), {
      ...device,
      generation: 1,
    });
    await screen.findByText('MQTT off');

    expect(screen.getByRole('switch')).toBeChecked();
    expect(input('shelly-mqtt-host')).toBeEnabled();
    expect(screen.getByText('Enabling MQTT on a Gen1 device turns off Shelly Cloud on that device.')).toBeVisible();
  });

  it('explains Zigbee mode and disables the form without a save', async () => {
    renderDrawer(mqttState({ zigbeeMode: true, enabled: false, host: '' }));

    expect(await screen.findByText('Device in Zigbee mode')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Save and restart/ })).not.toBeInTheDocument();
    expect(input('shelly-mqtt-host')).toBeDisabled();
    expect(screen.getByRole('switch')).toBeDisabled();
    expect(screen.getByRole('switch')).not.toBeChecked();
  });

  it('waits for the device after saving and warns about a broker user it could not remove', async () => {
    const user = userEvent.setup();
    vi.mocked(configureMqtt).mockResolvedValue({
      ...mqttState(),
      revokeFailed: { mqttServerId: 1, username: 'shelly-shellypro1-aabbcc' },
      restartUnconfirmed: true,
    });
    renderDrawer(mqttState({ provisioned: { mqttServerId: 1, username: 'shelly-shellypro1-aabbcc' } }));
    await screen.findByText('Not connected');

    await user.click(screen.getByRole('radio', { name: /Manual/ }));
    await user.type(input('shelly-mqtt-username'), 'manual-user');
    await user.type(input('shelly-mqtt-password'), 'pw');
    await user.click(screen.getByRole('button', { name: /Save and restart/ }));

    expect(await screen.findByText('The device restarts and connects to the broker…')).toBeInTheDocument();
    expect(screen.getByText(/could not remove the broker user “shelly-shellypro1-aabbcc”/)).toBeInTheDocument();
    expect(screen.getByText('Restart not confirmed')).toBeInTheDocument();
  });
});

describe('MqttConfigDrawer review fixes', () => {
  it('blocks saving automatic credentials once the selected server can no longer create broker users', async () => {
    vi.mocked(getMqttProvisioning).mockResolvedValue({ available: false, providerName: null });
    renderDrawer(mqttState({ provisioned: { mqttServerId: 2, username: 'shelly-shellypro1-aabbcc' } }));
    await screen.findByText('This server cannot create broker users automatically.');

    expect(screen.getByRole('radio', { name: /Create broker user automatically/ })).toBeChecked();
    expect(screen.getByRole('button', { name: /Save and restart/ })).toBeDisabled();
  });

  it('catches an invalid port and a new username without a password before saving, translated', async () => {
    const user = userEvent.setup();
    renderDrawer(mqttState());
    await screen.findByText('Not connected');

    await user.clear(input('shelly-mqtt-port'));
    await user.type(input('shelly-mqtt-port'), '70000');
    await user.click(screen.getByRole('button', { name: /Save and restart/ }));
    expect(await screen.findByText('Enter a port from 1 to 65535.')).toBeInTheDocument();

    await user.clear(input('shelly-mqtt-port'));
    await user.type(input('shelly-mqtt-port'), '1883');
    await user.clear(input('shelly-mqtt-username'));
    await user.type(input('shelly-mqtt-username'), 'other');
    await user.click(screen.getByRole('button', { name: /Save and restart/ }));
    expect(
      await screen.findByText('Enter a password: the device has no password for this username yet.'),
    ).toBeInTheDocument();
    expect(configureMqtt).not.toHaveBeenCalled();
  });

  it('promises to keep the password only while the username is the device one', async () => {
    const user = userEvent.setup();
    renderDrawer(mqttState());
    await screen.findByText('Not connected');
    expect(input('shelly-mqtt-password')).toHaveAttribute('placeholder', 'Leave empty to keep current');

    await user.type(input('shelly-mqtt-username'), '2');

    expect(input('shelly-mqtt-password')).not.toHaveAttribute('placeholder', 'Leave empty to keep current');
  });

  it('keeps a save that finishes after switching devices out of the new device', async () => {
    const user = userEvent.setup();
    let finish: (value: Awaited<ReturnType<typeof configureMqtt>>) => void = () => undefined;
    vi.mocked(configureMqtt).mockReturnValue(new Promise((resolve) => (finish = resolve)));
    const { rerender } = renderDrawer(mqttState());
    await screen.findByText('Not connected');
    await user.click(screen.getByRole('button', { name: /Save and restart/ }));

    vi.mocked(getMqttState).mockResolvedValue(mqttState({ host: 'other.lan', username: 'other' }));
    const other = { ...device, id: 5 };
    rerender(<MqttConfigDrawer device={other} onOpenChange={() => undefined} onFailed={() => undefined} />);
    await vi.waitFor(() => expect(input('shelly-mqtt-host')).toHaveValue('other.lan'));
    await act(async () =>
      finish({ ...mqttState({ host: 'first.lan' }), revokeFailed: null, restartUnconfirmed: false }),
    );

    expect(input('shelly-mqtt-host')).toHaveValue('other.lan');
    expect(input('shelly-mqtt-username')).toHaveValue('other');
  });

  it('offers to read the device again after a failed read', async () => {
    const user = userEvent.setup();
    vi.mocked(getMqttState).mockRejectedValueOnce(new Error('the device could not be reached'));
    render(<MqttConfigDrawer device={device} onOpenChange={() => undefined} onFailed={() => undefined} />);
    await screen.findByText('MQTT settings could not be read');

    vi.mocked(getMqttState).mockResolvedValue(mqttState({ connected: true }));
    await user.click(screen.getByRole('button', { name: /Refresh/ }));

    expect(await screen.findByText('Connected')).toBeInTheDocument();
  });
});

describe('useMqttConnectionPoll', () => {
  it('polls until the device reports itself connected', async () => {
    vi.useFakeTimers();
    vi.mocked(getMqttState)
      .mockRejectedValueOnce(new Error('restarting'))
      .mockResolvedValueOnce(mqttState({ connected: false }))
      .mockResolvedValueOnce(mqttState({ connected: true }));
    const onState = vi.fn();
    const { result } = renderHook(() => useMqttConnectionPoll(4, onState));

    act(() => result.current.start());
    expect(result.current.phase).toBe('waiting');
    for (let i = 0; i < 3; i++) {
      await act(() => vi.advanceTimersByTimeAsync(MQTT_POLL_INTERVAL_MS));
    }

    expect(result.current.phase).toBe('connected');
    expect(getMqttState).toHaveBeenCalledTimes(3);
    expect(onState).toHaveBeenLastCalledWith(expect.objectContaining({ connected: true }));
  });

  it('gives up after the timeout and can check again', async () => {
    vi.useFakeTimers();
    vi.mocked(getMqttState).mockResolvedValue(mqttState({ connected: false }));
    const { result } = renderHook(() => useMqttConnectionPoll(4, () => undefined));

    act(() => result.current.start());
    await act(() => vi.advanceTimersByTimeAsync(MQTT_POLL_TIMEOUT_MS + MQTT_POLL_INTERVAL_MS));
    expect(result.current.phase).toBe('timeout');
    const calls = vi.mocked(getMqttState).mock.calls.length;

    act(() => result.current.start());
    expect(result.current.phase).toBe('waiting');
    vi.mocked(getMqttState).mockResolvedValue(mqttState({ connected: true }));
    await act(() => vi.advanceTimersByTimeAsync(MQTT_POLL_INTERVAL_MS));
    expect(result.current.phase).toBe('connected');
    expect(vi.mocked(getMqttState).mock.calls.length).toBe(calls + 1);
  });
});

describe('mqtt form helpers', () => {
  it.each([
    ['localhost', true],
    ['127.0.0.1', true],
    ['::1', true],
    ['mosquitto', true],
    ['192.168.1.5', false],
    ['broker.example.com', false],
    ['fd00::5', false],
    ['', false],
  ])('flags %s as possibly unreachable: %s', (host, expected) => {
    expect(isLikelyUnreachableHost(host)).toBe(expected);
  });

  it('sends client id and prefix only when changed, and never TLS on Gen1', () => {
    const state = mqttState({ generation: 1, topicPrefix: null, tls: 'off' });
    const values = { ...initialMqttFormValues(state), tls: 'verify' as const, clientId: 'new-id', password: 'pw' };
    expect(toMqttConfigInput(values, state, null)).toEqual({
      enabled: true,
      host: '192.168.1.5',
      port: 1883,
      tls: 'off',
      clientId: 'new-id',
      topicPrefix: undefined,
      credentials: { mode: 'manual', username: 'pro1', password: 'pw' },
    });
  });
});
