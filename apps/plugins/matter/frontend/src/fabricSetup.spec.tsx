// @vitest-environment jsdom
// The guided fabric setup (ATT-1464): the readiness gate on Commissioning, the page banner and the setup dialog.
import '@testing-library/jest-dom/vitest';
import { act, cleanup, configure, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { emptyFabric, fabricStatus, status } from './test-utils/fixtures';
import { ALL_KEYS, renderMatter, signIn } from './test-utils/renderMatter';

const api = vi.hoisted(() => ({ getSettings: vi.fn(), getStatus: vi.fn() }));
const fabric = vi.hoisted(() => ({ getFabricStatus: vi.fn(), createFabric: vi.fn() }));
const readiness = vi.hoisted(() => ({ getCommissioningReadiness: vi.fn() }));
vi.mock('./api', () => api);
vi.mock('./devices/api', async (original) => ({
  ...(await original<typeof import('./devices/api')>()),
  listNodes: vi.fn().mockResolvedValue({ fabricId: null, nodes: [] }),
}));
vi.mock('./commissioning/api', async (original) => ({
  ...(await original<typeof import('./commissioning/api')>()),
  getCurrentSession: vi.fn().mockResolvedValue(null),
}));
vi.mock('./fabric/api', () => fabric);
vi.mock('./fabric-setup/api', () => readiness);

configure({ testIdAttribute: 'data-cy' });

const READ = 'matter.devices.read';
const COMMISSION = 'matter.devices.commission';

const connected = status({
  capabilities: {
    capabilities: [
      { family: 'commissioning', available: true },
      { family: 'inventory', available: true },
      { family: 'fabric', available: true },
    ],
  },
});

/** Hides and shows the browser tab: the readiness poll runs once when the tab becomes visible again. */
function revisitBrowserTab() {
  let state: DocumentVisibilityState = 'hidden';
  Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => state });
  act(() => void document.dispatchEvent(new Event('visibilitychange')));
  state = 'visible';
  act(() => void document.dispatchEvent(new Event('visibilitychange')));
}

/** The setup code input and the prepare step: never there while the fabric is not ready. */
function expectNoCodeInput() {
  expect(screen.queryByTestId('matter-prepare-step')).not.toBeInTheDocument();
  expect(screen.queryByTestId('matter-code-step')).not.toBeInTheDocument();
  expect(screen.queryByTestId('matter-commissioning-flow')).not.toBeInTheDocument();
}

beforeEach(() => {
  signIn(...ALL_KEYS);
  api.getStatus.mockResolvedValue(connected);
  api.getSettings.mockResolvedValue(null);
  fabric.getFabricStatus.mockResolvedValue(emptyFabric());
  readiness.getCommissioningReadiness.mockResolvedValue({ state: 'no_fabric' });
});

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

describe('a fresh installation, for an administrator', () => {
  it('shows the setup banner on a tab other than Infrastructure and Commissioning', async () => {
    renderMatter('/matter/devices');
    const banner = await screen.findByTestId('matter-fabric-setup-banner');
    expect(screen.getByText('Set up Matter first')).toBeInTheDocument();
    expect(within(banner).getByTestId('matter-term-fabric-short')).toHaveTextContent(
      'The fabric is the secure Matter network',
    );
    expect(within(banner).getByRole('button', { name: 'Set up Matter' })).toBeInTheDocument();
    cleanup();
    // Commissioning: the gate says the same in place of the flow, once.
    renderMatter('/matter/commissioning');
    await screen.findByTestId('matter-commissioning-no-fabric');
    expect(screen.queryByTestId('matter-fabric-setup-banner')).not.toBeInTheDocument();
    expect(screen.getAllByRole('button', { name: 'Set up Matter' })).toHaveLength(1);
    cleanup();
    vi.clearAllMocks();
    // Infrastructure: the fabric section polls the fabric itself, so the page asks nothing more there.
    renderMatter('/matter/infrastructure');
    await screen.findByTestId('matter-infrastructure-tab');
    expect(screen.queryByTestId('matter-fabric-setup-banner')).not.toBeInTheDocument();
    revisitBrowserTab();
    expect(readiness.getCommissioningReadiness).not.toHaveBeenCalled();
  });

  it('sets up a fabric from Commissioning without leaving it, creating only on "Create fabric"', async () => {
    const user = userEvent.setup();
    renderMatter('/matter/commissioning');
    const gate = await screen.findByTestId('matter-commissioning-no-fabric');
    expectNoCodeInput();
    expect(screen.getByTestId('matter-commissioning-steps')).toBeInTheDocument();

    await user.click(within(gate).getByRole('button', { name: 'Set up Matter' }));
    const dialog = await screen.findByTestId('matter-fabric-setup-dialog');
    expect(dialog).toHaveTextContent(/secure Matter network of your Attraccess installation/);
    expect(dialog).toHaveTextContent(/Every device you add joins the fabric/);
    expect(dialog).toHaveTextContent(/Back up the Attraccess database/);
    expect(dialog).toHaveTextContent(/factory reset/);
    // The same warning as on the Infrastructure tab, with what keeps the fabric.
    expect(within(dialog).getByTestId('matter-fabric-setup-uninstall-warning')).toHaveTextContent(
      'Disabling or upgrading the plugin keeps the fabric.',
    );
    // The glossary line already defines the fabric; the dialog text must not define it a second time.
    expect(dialog.textContent?.match(/The fabric is the/g)).toHaveLength(1);
    expect(within(dialog).queryByRole('button', { name: /restore/i })).not.toBeInTheDocument();
    expect(fabric.createFabric).not.toHaveBeenCalled();

    fabric.createFabric.mockResolvedValue(fabricStatus());
    await user.click(within(dialog).getByRole('button', { name: 'Create fabric' }));
    expect(fabric.createFabric).toHaveBeenCalledTimes(1);
    await waitFor(() => expect(screen.queryByTestId('matter-fabric-setup-dialog')).not.toBeInTheDocument());

    expect(screen.getByTestId('location')).toHaveTextContent('/matter/commissioning');
    expect(await screen.findByTestId('matter-prepare-step')).toBeInTheDocument();
    expect(screen.queryByTestId('matter-commissioning-no-fabric')).not.toBeInTheDocument();
    expect(screen.queryByTestId('matter-fabric-setup-banner')).not.toBeInTheDocument();
  });

  it('creates nothing when the dialog is cancelled', async () => {
    const user = userEvent.setup();
    renderMatter('/matter/devices');
    const banner = await screen.findByTestId('matter-fabric-setup-banner');
    await user.click(within(banner).getByRole('button', { name: 'Set up Matter' }));
    const dialog = await screen.findByTestId('matter-fabric-setup-dialog');
    await user.click(within(dialog).getByRole('button', { name: 'Cancel' }));
    await waitFor(() => expect(screen.queryByTestId('matter-fabric-setup-dialog')).not.toBeInTheDocument());
    expect(fabric.createFabric).not.toHaveBeenCalled();
    expect(screen.getByTestId('matter-fabric-setup-banner')).toBeInTheDocument();
  });

  it('shows a failed create in the dialog, with no fabric', async () => {
    const user = userEvent.setup();
    fabric.createFabric.mockRejectedValue(new Error('boom'));
    renderMatter('/matter/commissioning');
    await user.click(await screen.findByTestId('matter-commissioning-setup-open'));
    await user.click(screen.getByRole('button', { name: 'Create fabric' }));
    expect(await screen.findByText('The fabric could not be created')).toBeInTheDocument();
    expect(screen.getByTestId('matter-fabric-setup-dialog')).toBeInTheDocument();
    expect(screen.getByTestId('matter-commissioning-no-fabric')).toBeInTheDocument();
    expectNoCodeInput();
  });
});

describe('users who may not set up Matter', () => {
  it('tells a reader with the commission key who has to set it up, with no setup button and no code input', async () => {
    signIn(READ, COMMISSION);
    renderMatter('/matter/commissioning');
    expect(await screen.findByTestId('matter-commissioning-setup-ask-admin')).toHaveTextContent(
      'Manage Matter devices',
    );
    expect(screen.queryByRole('button', { name: 'Set up Matter' })).not.toBeInTheDocument();
    expectNoCodeInput();
    cleanup();
    renderMatter('/matter/devices');
    expect(await screen.findByTestId('matter-fabric-setup-banner-ask-admin')).toHaveTextContent(
      'Manage Matter devices',
    );
    expect(screen.queryByRole('button', { name: 'Set up Matter' })).not.toBeInTheDocument();
  });

  it('gates a commission-only user through the readiness endpoint, never the fabric status', async () => {
    signIn(COMMISSION, 'thread.network.read');
    renderMatter('/matter/commissioning');
    expect(await screen.findByTestId('matter-commissioning-setup-ask-admin')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Set up Matter' })).not.toBeInTheDocument();
    expectNoCodeInput();
    expect(readiness.getCommissioningReadiness).toHaveBeenCalled();
    expect(fabric.getFabricStatus).not.toHaveBeenCalled();
  });

  it('derives the banner from the fabric status for a reader without the commission key', async () => {
    signIn(READ);
    renderMatter('/matter/devices');
    expect(await screen.findByTestId('matter-fabric-setup-banner-ask-admin')).toBeInTheDocument();
    expect(readiness.getCommissioningReadiness).not.toHaveBeenCalled();
  });
});

describe('a sidecar that is not connected or not reachable', () => {
  it.each([
    ['not_connected', 'until the sidecar is connected'],
    ['unreachable', 'cannot be checked right now'],
  ])('%s: no fabric prompt and no code input', async (state, text) => {
    api.getStatus.mockResolvedValue(status({ state: 'degraded', reason: 'unavailable', capabilities: null }));
    readiness.getCommissioningReadiness.mockResolvedValue({ state });
    renderMatter('/matter/commissioning');
    expect(await screen.findByTestId('matter-commissioning-not-ready')).toHaveTextContent(text);
    expect(await screen.findByTestId('matter-degraded-banner')).toBeInTheDocument();
    expect(screen.queryByTestId('matter-fabric-setup-banner')).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Set up Matter' })).not.toBeInTheDocument();
    expectNoCodeInput();
  });

  it('unreachable on a connected sidecar: the notice, no prompt anywhere, no code input', async () => {
    readiness.getCommissioningReadiness.mockResolvedValue({ state: 'unreachable' });
    renderMatter('/matter/commissioning');
    expect(await screen.findByTestId('matter-commissioning-not-ready')).toHaveTextContent(
      'cannot be checked right now',
    );
    expect(screen.queryByTestId('matter-commissioning-empty')).not.toBeInTheDocument();
    expectNoCodeInput();
    cleanup();
    renderMatter('/matter/devices');
    await waitFor(() => expect(readiness.getCommissioningReadiness).toHaveBeenCalled());
    await screen.findByTestId('matter-tab-devices');
    expect(screen.queryByTestId('matter-fabric-setup-banner')).not.toBeInTheDocument();
  });

  it.each([
    ['insecure_transport', 'Matter needs TLS or a sidecar on this machine'],
    ['owned_elsewhere', 'Another Attraccess instance holds the storage'],
    ['failed', 'Matter could not start from the storage'],
  ])('unreachable with the storage %s: says the storage state, not "try again"', async (storage, text) => {
    readiness.getCommissioningReadiness.mockResolvedValue({ state: 'unreachable', storage });
    renderMatter('/matter/commissioning');
    const notice = await screen.findByTestId('matter-commissioning-not-ready');
    expect(notice).toHaveTextContent(text);
    expect(notice).not.toHaveTextContent('cannot be checked right now');
  });

  it('shows the not-ready notice when the first readiness check fails', async () => {
    readiness.getCommissioningReadiness.mockRejectedValue(new Error('offline'));
    renderMatter('/matter/commissioning');
    expect(await screen.findByTestId('matter-commissioning-not-ready')).toBeInTheDocument();
    expectNoCodeInput();
  });

  it('shows only a spinner while the readiness is unknown', async () => {
    readiness.getCommissioningReadiness.mockReturnValue(new Promise(() => undefined));
    renderMatter('/matter/commissioning');
    expect(await screen.findByTestId('matter-commissioning-readiness-loading')).toBeInTheDocument();
    expect(screen.queryByTestId('matter-fabric-setup-banner')).not.toBeInTheDocument();
    expectNoCodeInput();
  });
});

describe('a ready fabric', () => {
  it('shows the commissioning flow and no fabric prompt', async () => {
    readiness.getCommissioningReadiness.mockResolvedValue({ state: 'ready' });
    renderMatter('/matter/commissioning');
    expect(await screen.findByTestId('matter-prepare-step')).toBeInTheDocument();
    expect(screen.queryByTestId('matter-fabric-setup-banner')).not.toBeInTheDocument();
    expect(screen.queryByTestId('matter-commissioning-no-fabric')).not.toBeInTheDocument();
  });

  it.each([
    ['a failed readiness check', () => readiness.getCommissioningReadiness.mockRejectedValue(new Error('offline'))],
    ['a passing "unreachable"', () => readiness.getCommissioningReadiness.mockResolvedValue({ state: 'unreachable' })],
  ])('keeps a running flow mounted through %s', async (_name, next) => {
    readiness.getCommissioningReadiness.mockResolvedValue({ state: 'ready' });
    renderMatter('/matter/commissioning');
    const prepare = await screen.findByTestId('matter-prepare-step');
    await waitFor(() => expect(api.getStatus).toHaveBeenCalled());
    await act(async () => undefined);
    const calls = readiness.getCommissioningReadiness.mock.calls.length;
    next();
    revisitBrowserTab();
    await waitFor(() => expect(readiness.getCommissioningReadiness).toHaveBeenCalledTimes(calls + 1));
    await act(async () => undefined);
    expect(screen.getByTestId('matter-prepare-step')).toBe(prepare);
    expect(screen.queryByTestId('matter-commissioning-not-ready')).not.toBeInTheDocument();
  });

  it('brings the gate back on a definite "no fabric"', async () => {
    readiness.getCommissioningReadiness.mockResolvedValue({ state: 'ready' });
    renderMatter('/matter/commissioning');
    await screen.findByTestId('matter-prepare-step');
    readiness.getCommissioningReadiness.mockResolvedValue({ state: 'no_fabric' });
    revisitBrowserTab();
    expect(await screen.findByTestId('matter-commissioning-no-fabric')).toBeInTheDocument();
    expectNoCodeInput();
  });
});
