// @vitest-environment jsdom
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { zigbeeApi, type ZigbeeState } from './api';
import { SwitchError, switchToZigbee } from './switchRun';
import { ZigbeeSection } from './ZigbeeSection';

vi.mock('./api', () => ({
  zigbeeApi: {
    state: vi.fn(),
    bridges: vi.fn(),
    device: vi.fn(),
    disable: vi.fn(),
    remove: vi.fn(),
    unlink: vi.fn(),
    forceRemove: vi.fn(),
    enable: vi.fn(),
    replace: vi.fn(),
    previewReplacement: vi.fn(),
  },
}));
vi.mock('./switchRun', async (original) => ({
  ...(await original<typeof import('./switchRun')>()),
  switchToZigbee: vi.fn(),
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
const report = { flows: [], hidden: { converted: 0, conflicts: 0 }, waiting: 0 };
const bridge = { id: 1, name: null, baseTopic: 'zigbee2mqtt', mqttServerName: 'Workshop', status: 'online' };

let client: QueryClient;
const onSaved = vi.fn();
const show = () =>
  render(
    <QueryClientProvider client={client}>
      <MemoryRouter>
        <ZigbeeSection deviceId="A8032ABE5434" onSaved={onSaved} />
      </MemoryRouter>
    </QueryClientProvider>,
  );
const slow = { timeout: 10_000 };

const notFound = () => Object.assign(new Error('There is no such device.'), { status: 404 });
const linked: ZigbeeState = { ...state, link: { deviceId: '0x1', parts: {} } };
const zigbeeDevice = (patch = {}) => ({
  provider: 'zigbee2mqtt',
  id: '0x1',
  name: 'Kiln relay',
  parts: [],
  flows: [],
  ...patch,
});
/** What the section asks again, as a focus of the browser tab does. */
const refetch = () => client.invalidateQueries();

beforeEach(() => {
  client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  vi.resetAllMocks();
  vi.mocked(zigbeeApi.state).mockResolvedValue(state);
  vi.mocked(zigbeeApi.bridges).mockResolvedValue([bridge]);
  vi.mocked(zigbeeApi.device).mockResolvedValue({
    provider: 'shelly',
    id: 'A8032ABE5434',
    name: 'Kiln relay',
    parts: [],
    flows: [{ id: 3, name: 'Night off', enabled: true, stopped: false, resourceId: null, resourceName: null }],
  });
  vi.mocked(zigbeeApi.disable).mockResolvedValue(null);
  vi.mocked(zigbeeApi.remove).mockResolvedValue(null);
});
afterEach(cleanup);

it('explains and links when the Zigbee2MQTT plugin is missing', async () => {
  vi.mocked(zigbeeApi.bridges).mockRejectedValue(notFound());
  show();
  const link = await screen.findByRole('link', { name: 'Install plugins' }, slow);
  expect(link.getAttribute('href')).toBe('/settings/plugins');
});

it('warns and names the flows before it switches, and only after a confirmation', async () => {
  vi.mocked(switchToZigbee).mockResolvedValue({ deviceId: '0x1', report, renamed: true, reachable: false });
  show();
  expect(await screen.findByText(/Matter stops working/, undefined, slow)).toBeTruthy();
  expect(await screen.findByRole('link', { name: 'Night off' }, slow)).toBeTruthy();
  fireEvent.click(screen.getByRole('button', { name: 'Switch to Zigbee' }));
  expect(await screen.findByText(/Make sure that nothing runs on it/, undefined, slow)).toBeTruthy();
  expect(switchToZigbee).not.toHaveBeenCalled();
});

it('offers to continue or go back when Zigbee is on but nothing is linked', async () => {
  vi.mocked(zigbeeApi.state).mockResolvedValue({ ...state, enabled: true });
  vi.mocked(switchToZigbee).mockResolvedValue({ deviceId: '0x1', report, renamed: true, reachable: false });
  show();
  fireEvent.click(await screen.findByRole('button', { name: 'Back to Wi-Fi' }, slow));
  // It restarts the Shelly, so it asks first.
  expect(await screen.findByText(/Make sure that nothing runs on it/, undefined, slow)).toBeTruthy();
  expect(zigbeeApi.disable).not.toHaveBeenCalled();
  fireEvent.click(within(screen.getByRole('alertdialog')).getByRole('button', { name: 'Back to Wi-Fi' }));
  await waitFor(() => expect(zigbeeApi.disable).toHaveBeenCalledWith('A8032ABE5434'), slow);
  fireEvent.click(await screen.findByRole('button', { name: 'Continue' }, slow));
  expect(await screen.findByText('The Shelly now works over Zigbee.', undefined, slow)).toBeTruthy();
  expect(screen.getByText(/no longer answers over Wi-Fi/)).toBeTruthy();
});

it('checks the flows before it offers to go back to Wi-Fi', async () => {
  vi.mocked(zigbeeApi.state).mockResolvedValue({ ...state, link: { deviceId: '0x1', parts: {} } });
  vi.mocked(zigbeeApi.previewReplacement).mockResolvedValue(report);
  show();
  expect(screen.queryByRole('button', { name: 'Back to Wi-Fi' })).toBeNull();
  fireEvent.click(await screen.findByRole('button', { name: 'Check the flows' }, slow));
  expect(await screen.findByRole('button', { name: 'Back to Wi-Fi' }, slow)).toBeTruthy();
});

it('shows the outcome of a switch although the Shelly is linked by then', async () => {
  vi.mocked(zigbeeApi.state).mockResolvedValue({ ...state, enabled: true });
  vi.mocked(switchToZigbee).mockImplementation(async () => {
    vi.mocked(zigbeeApi.state).mockResolvedValue(linked);
    return { deviceId: '0x1', report, renamed: true, reachable: true };
  });
  show();
  fireEvent.click(await screen.findByRole('button', { name: 'Continue' }, slow));
  expect(await screen.findByText('The Shelly now works over Zigbee.', undefined, slow)).toBeTruthy();
  await refetch();
  expect(screen.getByText('The Shelly now works over Zigbee.')).toBeTruthy();
  expect(screen.getByRole('link', { name: 'Open the Zigbee device' })).toBeTruthy();
});

it('keeps a failure and its ways out while the Shelly does not answer', async () => {
  vi.mocked(zigbeeApi.state).mockResolvedValue({ ...state, enabled: true });
  vi.mocked(switchToZigbee).mockImplementation(async () => {
    vi.mocked(zigbeeApi.state).mockResolvedValue({ ...state, reachable: false, problem: 'unreachable' });
    throw new SwitchError('not_back');
  });
  show();
  fireEvent.click(await screen.findByRole('button', { name: 'Continue' }, slow));
  expect(await screen.findByText(/did not answer after the restart/, undefined, slow)).toBeTruthy();
  expect(screen.getByRole('button', { name: 'Continue' })).toBeTruthy();
  expect(screen.getByRole('button', { name: 'Back to Wi-Fi' })).toBeTruthy();
});

it('drops a request error once the Shelly answers again, but not why the switch stopped', async () => {
  vi.mocked(zigbeeApi.state).mockResolvedValue({ ...state, enabled: true });
  vi.mocked(switchToZigbee).mockImplementation(async () => {
    vi.mocked(zigbeeApi.state).mockResolvedValue({ ...state, reachable: false, problem: 'unreachable' });
    throw new SwitchError('not_back');
  });
  vi.mocked(zigbeeApi.disable).mockImplementation(async () => {
    vi.mocked(zigbeeApi.state).mockResolvedValue({ ...state, reachable: false, problem: 'unreachable' });
    throw new Error('connect EHOSTUNREACH');
  });
  show();
  fireEvent.click(await screen.findByRole('button', { name: 'Continue' }, slow));
  await screen.findByText(/did not answer after the restart/, undefined, slow);
  vi.mocked(zigbeeApi.state).mockResolvedValue({ ...state, enabled: true });
  await refetch();
  expect(screen.getByText(/did not answer after the restart/)).toBeTruthy();

  fireEvent.click(screen.getByRole('button', { name: 'Back to Wi-Fi' }));
  const dialog = await screen.findByRole('alertdialog', undefined, slow);
  fireEvent.click(within(dialog).getByRole('button', { name: 'Back to Wi-Fi' }));
  expect(await screen.findByText('connect EHOSTUNREACH', undefined, slow)).toBeTruthy();
  vi.mocked(zigbeeApi.state).mockResolvedValue({ ...state, enabled: true });
  await refetch();
  await waitFor(() => expect(screen.queryByText('connect EHOSTUNREACH')).toBeNull(), slow);
  expect(screen.getByRole('button', { name: 'Continue' })).toBeTruthy();
});

it('keeps a request error of a Shelly that answers', async () => {
  vi.mocked(zigbeeApi.state).mockResolvedValue({ ...state, enabled: true });
  vi.mocked(switchToZigbee).mockRejectedValue(new Error('The link was refused.'));
  show();
  fireEvent.click(await screen.findByRole('button', { name: 'Continue' }, slow));
  expect(await screen.findByText('The link was refused.', undefined, slow)).toBeTruthy();
  await refetch();
  expect(screen.getByText('The link was refused.')).toBeTruthy();
});

it('keeps a running switch while the Shelly restarts, shows the time left and stops on request', async () => {
  vi.mocked(zigbeeApi.state).mockResolvedValue({ ...state, enabled: true });
  let finish: () => void = () => undefined;
  let cancelled = () => false;
  vi.mocked(switchToZigbee).mockImplementation(async (input) => {
    cancelled = input.cancelled;
    input.onStep('joining');
    input.onRemaining(201);
    await new Promise<void>((resolve) => (finish = resolve));
    throw new SwitchError('not_joined');
  });
  show();
  fireEvent.click(await screen.findByRole('button', { name: 'Continue' }, slow));
  expect(await screen.findByText('Pairing is open · 3:21 left', undefined, slow)).toBeTruthy();
  vi.mocked(zigbeeApi.state).mockResolvedValue({ ...state, reachable: false, problem: 'unreachable' });
  await refetch();
  expect(screen.getByText('Wait until it joins')).toBeTruthy();
  expect(cancelled()).toBe(false);

  vi.mocked(zigbeeApi.state).mockResolvedValue({ ...state, enabled: true });
  fireEvent.click(screen.getByRole('button', { name: 'Stop' }));
  expect(cancelled()).toBe(true);
  finish();
  expect(await screen.findByRole('button', { name: 'Back to Wi-Fi' }, slow)).toBeTruthy();
  // Stopped on purpose: nothing to report.
  expect(screen.queryByRole('alert')).toBeNull();
});

it('names the devices "Back to Wi-Fi" could not recognise as the Shelly', async () => {
  vi.mocked(zigbeeApi.state).mockResolvedValue({ ...state, enabled: true });
  vi.mocked(switchToZigbee).mockImplementation(async (input) => {
    input.onJoined([
      { deviceId: '0x2', status: 'ready', name: '0x2', manufacturer: 'Shelly', model: 'Mini1' },
      { deviceId: state.address, status: 'ready', name: 'own', manufacturer: null, model: null },
    ]);
    throw new SwitchError('not_joined');
  });
  show();
  fireEvent.click(await screen.findByRole('button', { name: 'Continue' }, slow));
  await screen.findByText(/did not join/, undefined, slow);
  fireEvent.click(screen.getByRole('button', { name: 'Back to Wi-Fi' }));
  const dialog = await screen.findByRole('alertdialog', undefined, slow);
  fireEvent.click(within(dialog).getByRole('button', { name: 'Back to Wi-Fi' }));
  const leftover = await screen.findByRole('link', { name: 'Shelly · Mini1 · 0x2' }, slow);
  expect(leftover.getAttribute('href')).toBe('/devices/zigbee2mqtt/0x2');
  expect(screen.queryByRole('link', { name: new RegExp(state.address) })).toBeNull();
});

it('leads to adding a Zigbee device, where one connects, when there is no connection', async () => {
  vi.mocked(zigbeeApi.bridges).mockResolvedValue([]);
  show();
  const link = await screen.findByRole('link', { name: 'Set up Zigbee2MQTT' }, slow);
  expect(link.getAttribute('href')).toBe('/devices/new/zigbee2mqtt');
});

const confirmBack = async () => {
  fireEvent.click(await screen.findByRole('button', { name: 'Back to Wi-Fi' }, slow));
  const dialog = await screen.findByRole('alertdialog', undefined, slow);
  fireEvent.click(within(dialog).getByRole('button', { name: 'Back to Wi-Fi' }));
};

it('leaves Zigbee without the flows when the Zigbee device is gone, and lists them', async () => {
  vi.mocked(zigbeeApi.state).mockResolvedValue(linked);
  vi.mocked(zigbeeApi.device).mockResolvedValue(
    zigbeeDevice({
      missing: 'device_missing',
      flows: [{ id: 3, name: 'Night off', enabled: true, stopped: false, resourceId: null, resourceName: null }],
    }),
  );
  show();
  expect(await screen.findByText(/no longer knows the Zigbee device/, undefined, slow)).toBeTruthy();
  expect(screen.getByRole('link', { name: 'Night off' })).toBeTruthy();
  expect(screen.queryByRole('link', { name: 'Open the Zigbee device' })).toBeNull();
  vi.mocked(zigbeeApi.unlink).mockImplementation(async () => {
    vi.mocked(zigbeeApi.state).mockResolvedValue(state);
    return null;
  });
  await confirmBack();
  expect(await screen.findByText('The Shelly works over Wi-Fi again.', undefined, slow)).toBeTruthy();
  await refetch();
  expect(screen.getByText('The Shelly works over Wi-Fi again.')).toBeTruthy();
  // Nobody can change them back, so they stay listed.
  expect(screen.getByText('These flows use the Zigbee device. Change them by hand:')).toBeTruthy();
  expect(screen.getByRole('link', { name: 'Night off' })).toBeTruthy();
  expect(zigbeeApi.disable).toHaveBeenCalledWith('A8032ABE5434');
  expect(zigbeeApi.replace).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole('button', { name: 'Continue' }));
  expect(await screen.findByRole('button', { name: 'Switch to Zigbee' }, slow)).toBeTruthy();
});

it('says that the plugin is missing, and can still remove the link when the Shelly does not answer', async () => {
  vi.mocked(zigbeeApi.state).mockResolvedValue(linked);
  vi.mocked(zigbeeApi.bridges).mockRejectedValue(notFound());
  vi.mocked(zigbeeApi.device).mockRejectedValue(notFound());
  vi.mocked(zigbeeApi.state).mockResolvedValue({ ...linked, reachable: false, problem: 'unreachable' });
  show();
  expect(await screen.findByText(/the Zigbee2MQTT plugin is missing/, undefined, slow)).toBeTruthy();
  expect(screen.getByRole('link', { name: 'Install plugins' }).getAttribute('href')).toBe('/settings/plugins');
  expect(screen.queryByRole('button', { name: 'Only remove the link' })).toBeNull();
  await confirmBack();
  fireEvent.click(await screen.findByRole('button', { name: 'Only remove the link' }, slow));
  const dialog = await screen.findByRole('alertdialog', { name: 'Remove the link?' }, slow);
  fireEvent.click(within(dialog).getByRole('button', { name: 'Only remove the link' }));
  expect(await screen.findByText('The link is removed.', undefined, slow)).toBeTruthy();
  expect(zigbeeApi.unlink).toHaveBeenCalledWith('A8032ABE5434');
});
