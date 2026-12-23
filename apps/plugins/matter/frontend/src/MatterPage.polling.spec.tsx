// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest';
import { act, cleanup, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { ConnectionSettings, ConnectionStatus } from './api';
import { MatterAdminSettings } from './admin/MatterAdminSettings';
import { TestQueryProvider } from './test-utils/queryClient';
import { setMatterAuthData } from './permissions';
import { STATUS_POLL_MS } from './useMatterPage';

const api = vi.hoisted(() => ({
  getSettings: vi.fn(),
  getStatus: vi.fn(),
  saveSettings: vi.fn(),
  removeSettings: vi.fn(),
  reconnect: vi.fn(),
}));
vi.mock('./api', () => api);
// The fabric section has its own spec (fabric.spec.tsx).
vi.mock('./fabric/FabricSection', () => ({ FabricSection: () => <div data-testid="fabric-section-stub" /> }));

/** The parts of the page are marked with `data-cy`; this spec's own stubs use `data-testid`. */
const byCy = (cy: string) => document.querySelector(`[data-cy="${cy}"]`) as HTMLElement | null;

const signIn = (...effectivePermissions: string[]) =>
  act(() => setMatterAuthData({ authToken: '', user: {} as never, effectivePermissions }));

/** A token the form accepts (32+ printable ASCII characters). */
const SECRET = 'secret-token-0123456789-0123456789-abc';

const entry = {
  wireVersion: 1,
  attraccess: '^2.0.0',
  plugin: '0.5.1-alpha.0',
  sidecar: '0.5.1-alpha.0',
  matterJs: '0.18.2',
};
const baseStatus: ConnectionStatus = {
  state: 'not_configured',
  reason: null,
  reasonDetail: null,
  since: '2026-11-06T10:00:00.000Z',
  lastError: null,
  nextRetryAt: null,
  sidecar: null,
  wireVersion: 1,
  capabilities: null,
  insecureTransport: false,
  supported: [entry],
};
const empty: ConnectionSettings = {
  url: null,
  credentialConfigured: false,
  credentialUpdatedAt: null,
  caCertificate: null,
  updatedAt: null,
  source: 'settings',
  deploymentTrust: null,
  deploymentProblem: null,
};
const configured: ConnectionSettings = {
  url: 'https://matter.example.com',
  credentialConfigured: true,
  credentialUpdatedAt: '2026-11-05T09:00:00.000Z',
  caCertificate: '-----BEGIN CERTIFICATE-----\nAAAA\n-----END CERTIFICATE-----',
  updatedAt: '2026-11-05T09:00:00.000Z',
  source: 'settings',
  deploymentTrust: null,
  deploymentProblem: null,
};

// The status and settings polling of the Infrastructure tab.
function renderAt(path: string) {
  return render(
    <TestQueryProvider>
      <MemoryRouter initialEntries={[path]}>
        <Routes>
          <Route path="/settings" element={<MatterAdminSettings />} />
        </Routes>
      </MemoryRouter>
    </TestQueryProvider>,
  );
}

function renderPage(status: Partial<ConnectionStatus>, settings: ConnectionSettings = empty) {
  api.getStatus.mockResolvedValue({ ...baseStatus, ...status });
  api.getSettings.mockResolvedValue(settings);
  return renderAt('/settings?matterTab=infrastructure');
}

beforeEach(() => signIn('matter.devices.read', 'matter.devices.manage'));

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
  vi.useRealTimers();
});

describe('MatterPage polling', () => {
  it('skips a poll while the previous status request still hangs', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    renderPage({ state: 'connected' }, configured);
    await screen.findByText('Connected');
    const initial = api.getStatus.mock.calls.length;
    api.getStatus.mockReturnValue(new Promise(() => undefined));
    // The tick at 1x starts the hung request and the tick at 2x is skipped. Stop halfway to the request's timeout
    // at 3x, which falls due together with a tick, so the result does not depend on timer ordering.
    await act(async () => {
      await vi.advanceTimersByTimeAsync(STATUS_POLL_MS * 2.5);
    });
    expect(api.getStatus.mock.calls.length).toBe(initial + 1);
    // The hung request times out, so polling resumes instead of stopping for good.
    api.getStatus.mockResolvedValue({ ...baseStatus, state: 'connected' });
    await act(async () => {
      await vi.advanceTimersByTimeAsync(STATUS_POLL_MS * 2);
    });
    expect(api.getStatus.mock.calls.length).toBeGreaterThan(initial + 1);
  });

  it('says so when the status can no longer be read, instead of keeping the last answer as current', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    renderPage({ state: 'connected' }, configured);
    await screen.findByText('Connected');
    expect(screen.queryByText('The status may be out of date')).not.toBeInTheDocument();
    api.getStatus.mockRejectedValue(new Error('The request failed (HTTP 502).'));
    await act(async () => {
      await vi.advanceTimersByTimeAsync(STATUS_POLL_MS);
    });
    expect(await screen.findByText('The status may be out of date')).toBeInTheDocument();
    api.getStatus.mockResolvedValue({ ...baseStatus, state: 'connected' });
    await act(async () => {
      await vi.advanceTimersByTimeAsync(STATUS_POLL_MS);
    });
    await waitFor(() => expect(screen.queryByText('The status may be out of date')).not.toBeInTheDocument());
  });

  it('ignores a late poll answer that arrives after a newer one', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    const user = userEvent.setup({ advanceTimers: vi.advanceTimersByTime });
    api.saveSettings.mockResolvedValue(configured);
    renderPage({ state: 'connected' }, configured);
    await screen.findByText('Connected');
    let answerPoll: (status: ConnectionStatus) => void = () => undefined;
    api.getStatus.mockImplementationOnce(() => new Promise((resolve) => (answerPoll = resolve)));
    await act(async () => {
      await vi.advanceTimersByTimeAsync(STATUS_POLL_MS);
    });
    api.getStatus.mockResolvedValue({ ...baseStatus, state: 'connecting' });
    await user.click(screen.getByRole('button', { name: 'Save' }));
    expect(await screen.findByText('Connecting')).toBeInTheDocument();
    await act(async () => answerPoll({ ...baseStatus, state: 'degraded', reason: 'unavailable' }));
    expect(screen.getByText('Connecting')).toBeInTheDocument();
    expect(screen.queryByText('Degraded')).not.toBeInTheDocument();
  });
});

describe('MatterPage settings polling (ATT-1202)', () => {
  const elsewhere: ConnectionSettings = {
    ...configured,
    url: 'https://other.example.com',
    updatedAt: '2026-11-06T11:00:00.000Z',
  };

  it('warns an edited form about a change saved elsewhere and blocks Save until reload', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    const user = userEvent.setup({ advanceTimers: vi.advanceTimersByTime });
    renderPage({ state: 'connected' }, configured);
    const url = await screen.findByLabelText(/Sidecar URL/);
    await user.type(url, '/');
    api.getSettings.mockResolvedValue(elsewhere);
    await act(async () => {
      await vi.advanceTimersByTimeAsync(STATUS_POLL_MS);
    });
    await waitFor(() => expect(byCy('matter-settings-stale')).toBeInTheDocument());
    expect(screen.getByRole('button', { name: 'Save' })).toBeDisabled();
    expect(url).toHaveValue('https://matter.example.com/');
    await user.click(byCy('matter-settings-reload') as HTMLElement);
    expect(url).toHaveValue('https://other.example.com');
  });

  it('does not let a poll answered after a save bring the old settings back', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    const user = userEvent.setup({ advanceTimers: vi.advanceTimersByTime });
    renderPage({ state: 'connected' }, configured);
    const url = await screen.findByLabelText(/Sidecar URL/);
    let answerPoll: (settings: ConnectionSettings) => void = () => undefined;
    api.getSettings.mockImplementationOnce(() => new Promise((resolve) => (answerPoll = resolve)));
    await act(async () => {
      await vi.advanceTimersByTimeAsync(STATUS_POLL_MS);
    });
    await user.clear(url);
    await user.type(url, 'https://other.example.com');
    await user.type(screen.getByLabelText(/^Token/), SECRET);
    api.saveSettings.mockResolvedValue(elsewhere);
    await user.click(screen.getByRole('button', { name: 'Save' }));
    await user.click(within(await screen.findByRole('alertdialog')).getByRole('button', { name: 'Close' }));
    await act(async () => answerPoll(configured));
    expect(url).toHaveValue('https://other.example.com');
    expect(byCy('matter-settings-stale')).not.toBeInTheDocument();
  });

  it('polls the settings only while Infrastructure is open', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    signIn('matter.devices.read', 'matter.devices.manage', 'thread.network.read');
    api.getStatus.mockResolvedValue({ ...baseStatus, state: 'connected' });
    renderAt('/settings?matterTab=thread');
    await waitFor(() => expect(byCy('matter-thread-tab')).toBeInTheDocument());
    await act(async () => {
      await vi.advanceTimersByTimeAsync(STATUS_POLL_MS * 2);
    });
    expect(api.getStatus.mock.calls.length).toBeGreaterThanOrEqual(3);
    expect(api.getSettings).not.toHaveBeenCalled();
  });

  it('pauses the polls while the browser tab is hidden and refreshes once it is visible again', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    let visibility: DocumentVisibilityState = 'visible';
    const spy = vi.spyOn(document, 'visibilityState', 'get').mockImplementation(() => visibility);
    const setVisibility = (next: DocumentVisibilityState) =>
      act(() => {
        visibility = next;
        document.dispatchEvent(new Event('visibilitychange', { bubbles: true }));
      });
    try {
      renderPage({ state: 'connected' }, configured);
      await screen.findByLabelText(/Sidecar URL/);
      setVisibility('hidden');
      const status = api.getStatus.mock.calls.length;
      const settings = api.getSettings.mock.calls.length;
      await act(async () => {
        await vi.advanceTimersByTimeAsync(STATUS_POLL_MS * 3);
      });
      expect(api.getStatus.mock.calls.length).toBe(status);
      expect(api.getSettings.mock.calls.length).toBe(settings);
      setVisibility('visible');
      await waitFor(() => expect(api.getStatus.mock.calls.length).toBe(status + 1));
      expect(api.getSettings.mock.calls.length).toBe(settings + 1);
    } finally {
      spy.mockRestore();
    }
  });
});
