// @vitest-environment jsdom
// Regressions found while QA-ing the tabbed page in a browser: raw translation keys, hidden validation messages and
// error states without a way forward.
import '@testing-library/jest-dom/vitest';
import { cleanup, configure, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { detail, nodeList, status } from './test-utils/fixtures';
import { ALL_KEYS, renderMatter, signIn } from './test-utils/renderMatter';

const api = vi.hoisted(() => ({
  getSettings: vi.fn(),
  getStatus: vi.fn(),
  saveSettings: vi.fn(),
  removeSettings: vi.fn(),
  reconnect: vi.fn(),
}));
const devices = vi.hoisted(() => ({
  listNodes: vi.fn(),
  getNode: vi.fn(),
  getEndpointState: vi.fn(),
  getNodeHistory: vi.fn(),
}));
vi.mock('./api', () => api);
vi.mock('./devices/api', async (original) => ({ ...(await original<typeof import('./devices/api')>()), ...devices }));
vi.mock('./fabric/api', () => ({ getFabricStatus: vi.fn().mockResolvedValue(null) }));

configure({ testIdAttribute: 'data-cy' });

beforeEach(() => {
  signIn(...ALL_KEYS);
  api.getStatus.mockResolvedValue(status());
  api.getSettings.mockResolvedValue(null);
  devices.listNodes.mockResolvedValue(nodeList());
  devices.getEndpointState.mockResolvedValue({ nodeId: '1', endpointId: 1, states: [], capabilities: [] });
  devices.getNodeHistory.mockResolvedValue({ status: 'ok', items: [], nextCursor: null });
});

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

describe('Health', () => {
  it('labels a connected sidecar "Connected", not a raw translation key', async () => {
    renderMatter('/matter/health');
    await waitFor(() => expect(screen.getByTestId('matter-health-connection-level')).toHaveTextContent('Connected'));
    expect(document.body).not.toHaveTextContent('!!!');
  });

  it('shows the capability chips as "unknown" while the sidecar is not connected, without a sentence per chip', async () => {
    api.getStatus.mockResolvedValue(status({ state: 'degraded', reason: 'unavailable', capabilities: null }));
    renderMatter('/matter/health');
    const chip = await screen.findByTestId('matter-capability-thread');
    expect(chip).toHaveTextContent('Thread: unknown');
    expect(chip).not.toHaveTextContent('known while');
  });
});

describe('Thread', () => {
  it('does not claim the sidecar is not connected when the user cannot read its status', async () => {
    signIn('thread.network.read');
    renderMatter('/matter/thread');
    const notice = await screen.findByTestId('matter-family-notice-thread');
    expect(notice).toHaveTextContent(/is not shown here/);
    expect(notice).not.toHaveTextContent(/not connected/);
    expect(api.getStatus).not.toHaveBeenCalled();
  });
});

describe('Devices', () => {
  it('lets the user try again after the device failed to load', async () => {
    const user = userEvent.setup();
    devices.getNode.mockRejectedValue(new Error('id: Invalid UUID'));
    renderMatter('/matter/devices/1');
    const [error] = await screen.findAllByTestId('matter-device-error');
    devices.getNode.mockResolvedValue(detail('1'));
    await user.click(within(error).getByRole('button', { name: 'Try again' }));
    expect(await screen.findByTestId('matter-device-detail')).toBeInTheDocument();
  });
});
