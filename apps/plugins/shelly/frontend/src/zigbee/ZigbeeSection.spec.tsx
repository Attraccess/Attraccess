// @vitest-environment jsdom
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { zigbeeApi, type ZigbeeState } from './api';
import { switchToZigbee } from './switchRun';
import { ZigbeeSection } from './ZigbeeSection';

vi.mock('./api', () => ({
  zigbeeApi: {
    state: vi.fn(),
    bridges: vi.fn(),
    device: vi.fn(),
    disable: vi.fn(),
    remove: vi.fn(),
    unlink: vi.fn(),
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
const report = { flows: [], hidden: { converted: 0, conflicts: 0 } };
const bridge = { id: 1, name: null, baseTopic: 'zigbee2mqtt', status: 'online' };

const show = () =>
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <MemoryRouter>
        <ZigbeeSection deviceId="A8032ABE5434" />
      </MemoryRouter>
    </QueryClientProvider>,
  );
const slow = { timeout: 10_000 };

beforeEach(() => {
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
  vi.mocked(zigbeeApi.bridges).mockRejectedValue(new Error('404'));
  show();
  const link = await screen.findByRole('link', { name: 'Install plugins' }, slow);
  expect(link.getAttribute('href')).toBe('/settings/plugins');
});

it('warns and names the flows before it switches, and only after a confirmation', async () => {
  vi.mocked(switchToZigbee).mockResolvedValue({ deviceId: '0x1', report, reachable: false });
  show();
  expect(await screen.findByText(/Matter stops working/, undefined, slow)).toBeTruthy();
  expect(await screen.findByRole('link', { name: 'Night off' }, slow)).toBeTruthy();
  fireEvent.click(screen.getByRole('button', { name: 'Switch to Zigbee' }));
  expect(await screen.findByText(/Make sure that nothing runs on it/, undefined, slow)).toBeTruthy();
  expect(switchToZigbee).not.toHaveBeenCalled();
});

it('offers to continue or go back when Zigbee is on but nothing is linked', async () => {
  vi.mocked(zigbeeApi.state).mockResolvedValue({ ...state, enabled: true });
  vi.mocked(switchToZigbee).mockResolvedValue({ deviceId: '0x1', report, reachable: false });
  show();
  fireEvent.click(await screen.findByRole('button', { name: 'Go back to Wi-Fi' }, slow));
  await waitFor(() => expect(zigbeeApi.disable).toHaveBeenCalledWith('A8032ABE5434'), slow);
  fireEvent.click(screen.getByRole('button', { name: 'Continue' }));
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
