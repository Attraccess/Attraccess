// @vitest-environment jsdom
// What the Zigbee section says, asks and announces; ZigbeeSection.spec.tsx has what survives a restart of the Shelly.
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, cleanup, configure, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { zigbeeApi, type JoinedDevice, type ZigbeeState } from './api';
import { backToWifi, switchToZigbee, type SwitchInput } from './switchRun';
import { ZigbeeSection } from './ZigbeeSection';

// A busy computer needs longer than the default second to open a dialog.
configure({ asyncUtilTimeout: 10_000 });
vi.setConfig({ testTimeout: 30_000 });

vi.mock('./api', () => ({
  zigbeeApi: { state: vi.fn(), bridges: vi.fn(), device: vi.fn(), previewReplacement: vi.fn() },
}));
vi.mock('./switchRun', async (original) => ({
  ...(await original<typeof import('./switchRun')>()),
  switchToZigbee: vi.fn(),
  backToWifi: vi.fn(),
}));

const state: ZigbeeState = {
  name: 'Kiln relay',
  ipAddress: '192.0.2.7',
  reachable: true,
  problem: null,
  radio: true,
  enabled: false,
  networkState: null,
  address: '0xa8032afffebe5434',
  link: null,
};
const linked: ZigbeeState = { ...state, link: { deviceId: '0x1', parts: {} } };
const report = { flows: [], hidden: { converted: 0, conflicts: 0 }, waiting: 0 };
const bridge = { id: 1, name: null, baseTopic: 'zigbee2mqtt', mqttServerName: 'Workshop', status: 'online' };
const device = { provider: 'shelly', id: 'A8032ABE5434', name: 'Kiln relay', parts: [], flows: [] };
const joined = (deviceId: string): JoinedDevice => ({
  deviceId,
  status: 'ready',
  name: deviceId,
  manufacturer: 'Acme',
  model: 'Plug',
});
const onSaved = vi.fn();

const show = () =>
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <MemoryRouter>
        <ZigbeeSection deviceId="A8032ABE5434" onSaved={onSaved} />
      </MemoryRouter>
    </QueryClientProvider>,
  );
const button = (name: string) => screen.findByRole('button', { name });
const isDisabled = (element: HTMLElement) => (element as HTMLButtonElement).disabled;
const confirm = async (name: string) => {
  // Disabled while the flows are not known yet.
  await waitFor(() => expect(isDisabled(screen.getByRole('button', { name }))).toBe(false));
  fireEvent.click(await button(name));
  fireEvent.click(within(await screen.findByRole('alertdialog')).getByRole('button', { name }));
};

beforeEach(() => {
  vi.resetAllMocks();
  vi.mocked(zigbeeApi.state).mockResolvedValue(state);
  vi.mocked(zigbeeApi.bridges).mockResolvedValue([bridge]);
  vi.mocked(zigbeeApi.device).mockResolvedValue(device);
  vi.mocked(zigbeeApi.previewReplacement).mockResolvedValue(report);
});
afterEach(() => {
  vi.useRealTimers();
  cleanup();
});

describe('why the Shelly cannot be switched', () => {
  it.each([
    ['unreachable', /does not answer over Wi-Fi\. Check that it has power/],
    ['password', /no working admin password/],
    ['other_device', /Another device answers at the address/],
  ] as const)('%s', async (problem, text) => {
    vi.mocked(zigbeeApi.state).mockResolvedValue({ ...state, reachable: false, problem });
    show();
    expect(await screen.findByText(text)).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Switch to Zigbee' })).toBeNull();
  });

  it('a failure of the Zigbee2MQTT plugin is not a missing plugin', async () => {
    const error = Object.assign(new Error('Internal server error'), { status: 500 });
    vi.mocked(zigbeeApi.bridges).mockRejectedValue(error);
    show();
    expect((await screen.findByRole('alert')).textContent).toContain('Internal server error');
    expect(screen.queryByRole('link', { name: 'Install plugins' })).toBeNull();
  });

  it('a connection that is offline, until it is online again', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    vi.mocked(zigbeeApi.bridges).mockResolvedValue([{ ...bridge, status: 'offline' }]);
    show();
    expect(await screen.findByText(/connected but offline/)).toBeTruthy();
    expect(screen.queryByRole('link', { name: 'Set up Zigbee2MQTT' })).toBeNull();
    expect(isDisabled(await button('Switch to Zigbee'))).toBe(true);
    vi.mocked(zigbeeApi.bridges).mockResolvedValue([bridge]);
    await act(() => vi.advanceTimersByTimeAsync(5_000));
    await waitFor(() => expect(screen.queryByText(/connected but offline/)).toBeNull());
    expect(isDisabled(await button('Switch to Zigbee'))).toBe(false);
  });

  it('flows that cannot be loaded, until they are', async () => {
    vi.mocked(zigbeeApi.device).mockRejectedValue(new Error('500'));
    show();
    expect(await screen.findByText('The flows that use it could not be loaded.')).toBeTruthy();
    expect(isDisabled(await button('Switch to Zigbee'))).toBe(true);
    vi.mocked(zigbeeApi.device).mockResolvedValue(device);
    fireEvent.click(await button('Try again'));
    expect(await screen.findByText('No flow uses it.')).toBeTruthy();
    expect(isDisabled(await button('Switch to Zigbee'))).toBe(false);
  });
});

it('tells several installations apart by their MQTT server', async () => {
  vi.mocked(zigbeeApi.bridges).mockResolvedValue([bridge, { ...bridge, id: 2, mqttServerName: 'Hall' }]);
  show();
  const list = await screen.findByRole('listbox', { name: 'Which Zigbee2MQTT?' });
  expect(screen.getByRole('heading', { name: 'Which Zigbee2MQTT?' })).toBeTruthy();
  expect(within(list).getByText('Workshop')).toBeTruthy();
  fireEvent.click(within(list).getByText('Hall'));
  vi.mocked(switchToZigbee).mockResolvedValue(null);
  await confirm('Switch to Zigbee');
  await waitFor(() => expect(switchToZigbee).toHaveBeenCalled());
  expect(vi.mocked(switchToZigbee).mock.calls[0][0].bridgeId).toBe(2);
});

describe('while it switches', () => {
  /** A switch that waits at a step until it is told how it ends. */
  const started = async () => {
    let input!: SwitchInput;
    let finish!: (value: Awaited<ReturnType<typeof switchToZigbee>>) => void;
    vi.mocked(switchToZigbee).mockImplementation((given) => {
      input = given;
      return new Promise((resolve) => (finish = resolve));
    });
    show();
    await confirm('Switch to Zigbee');
    await screen.findByText(/Keep this page open/);
    return { input, finish };
  };
  const heading = (name: string | RegExp) => screen.findByRole('heading', { name });

  it('announces each step, tells the state of every step in words and moves the focus with the view', async () => {
    const { input, finish } = await started();
    const title = await heading('Switching "Kiln relay" to Zigbee');
    await waitFor(() => expect(document.activeElement).toBe(title));
    expect(screen.getByRole('status').textContent).toBe('Current step: Open pairing');

    act(() => input.onStep('enabling'));
    expect(screen.getByRole('status').textContent).toBe('Current step: Switch Zigbee on and restart the Shelly');
    const steps = screen.getAllByRole('listitem').map((item) => item.textContent);
    expect(steps.slice(0, 3)).toEqual([
      'Open pairingdone',
      'Switch Zigbee on and restart the Shellyin progress',
      'Wait until it joinsnot started',
    ]);

    expect(onSaved).not.toHaveBeenCalled();
    await act(async () => finish({ deviceId: '0x1', report, renamed: false, reachable: true }));
    const done = await heading('The Shelly now works over Zigbee.');
    await waitFor(() => expect(document.activeElement).toBe(done));
    expect(screen.getByText(/The name could not be carried over/)).toBeTruthy();
    expect(onSaved).toHaveBeenCalled();
  });

  it('takes a device for the Shelly only after it was selected and confirmed', async () => {
    const { input } = await started();
    act(() => {
      input.onStep('joining');
      input.onCandidates([joined('0x2'), joined('0x3')]);
    });
    expect(screen.getByRole('status').textContent).toMatch(/^Devices joined that cannot be recognized/);
    expect(isDisabled(await button('This is the Shelly'))).toBe(true);
    fireEvent.click(screen.getByRole('option', { name: /0x3/ }));
    expect(screen.getByRole('option', { name: /0x3/ }).getAttribute('aria-selected')).toBe('true');
    expect(input.chosen()).toBeNull();

    fireEvent.click(await button('This is the Shelly'));
    const dialog = await screen.findByRole('alertdialog', { name: 'Is this the Shelly?' });
    expect(within(dialog).getByText(/gets the name of the Shelly and takes over its flows/)).toBeTruthy();
    expect(input.chosen()).toBeNull();
    fireEvent.click(within(dialog).getByRole('button', { name: 'This is the Shelly' }));
    await waitFor(() => expect(input.chosen()).toBe('0x3'));
    expect(await screen.findByText(/still reading the device/)).toBeTruthy();
  });
});

describe('back to Wi-Fi', () => {
  beforeEach(() => void vi.mocked(zigbeeApi.state).mockResolvedValue(linked));

  it('stays on Zigbee while a flow cannot change, and can be tried again', async () => {
    vi.mocked(backToWifi).mockResolvedValue({ report: { ...report, waiting: 1 }, left: false, stillListed: false });
    show();
    fireEvent.click(await button('Check the flows'));
    const checked = await screen.findByRole('heading', { name: 'What happens to the flows' });
    await waitFor(() => expect(document.activeElement).toBe(checked));
    expect(screen.queryByText(/stays on Zigbee for now/)).toBeNull();
    await confirm('Back to Wi-Fi');
    expect(await screen.findByText(/stays on Zigbee for now/)).toBeTruthy();
    expect(screen.queryByText('The Shelly works over Wi-Fi again.')).toBeNull();

    vi.mocked(backToWifi).mockResolvedValue({ report, left: true, stillListed: false });
    await confirm('Back to Wi-Fi');
    const done = await screen.findByRole('heading', { name: 'The Shelly works over Wi-Fi again.' });
    await waitFor(() => expect(document.activeElement).toBe(done));
    expect(screen.queryByText(/still lists this device/)).toBeNull();
    expect(onSaved).toHaveBeenCalled();
  });

  it('says so before it is started when a flow cannot change', async () => {
    vi.mocked(zigbeeApi.previewReplacement).mockResolvedValue({ ...report, waiting: 1 });
    show();
    fireEvent.click(await button('Check the flows'));
    expect(await screen.findByText(/stays on Zigbee for now/)).toBeTruthy();
  });

  it('names the device Zigbee2MQTT still lists', async () => {
    vi.mocked(backToWifi).mockResolvedValue({ report, left: true, stillListed: true });
    show();
    fireEvent.click(await button('Check the flows'));
    await confirm('Back to Wi-Fi');
    expect(await screen.findByText('Zigbee2MQTT still lists this device. Delete it in Zigbee2MQTT: 0x1')).toBeTruthy();
  });

  it('shows a refusal in the language of the page', async () => {
    const text = { en: 'The device could not be reached.', de: 'Das Gerät war nicht erreichbar.' };
    vi.mocked(backToWifi).mockRejectedValue(Object.assign(new Error('Bad Gateway'), { status: 502, text }));
    show();
    fireEvent.click(await button('Check the flows'));
    await confirm('Back to Wi-Fi');
    expect((await screen.findByRole('alert')).textContent).toContain(text.en);
  });
});
