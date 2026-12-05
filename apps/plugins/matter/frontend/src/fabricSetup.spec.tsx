// @vitest-environment jsdom
// The guided fabric setup (ATT-1464): the readiness gate on Commissioning, the page banner and the setup dialog.
import '@testing-library/jest-dom/vitest';
import { act, cleanup, configure, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { FabricBackupStatus } from './fabric-backup/api';
import { status } from './test-utils/fixtures';
import { ALL_KEYS, renderMatter, signIn } from './test-utils/renderMatter';

const api = vi.hoisted(() => ({ getSettings: vi.fn(), getStatus: vi.fn() }));
const fabric = vi.hoisted(() => ({ getFabricStatus: vi.fn(), createFabric: vi.fn(), acknowledgeRecoveryKey: vi.fn() }));
const readiness = vi.hoisted(() => ({ getCommissioningReadiness: vi.fn() }));
vi.mock('./api', () => api);
vi.mock('./devices/api', async (original) => ({
  ...(await original<typeof import('./devices/api')>()),
  listNodes: vi.fn().mockResolvedValue([]),
  getReconciliation: vi.fn().mockResolvedValue({}),
}));
vi.mock('./commissioning/api', async (original) => ({
  ...(await original<typeof import('./commissioning/api')>()),
  getCurrentSession: vi.fn().mockResolvedValue(null),
}));
vi.mock('./fabric-backup/api', async (original) => ({
  ...(await original<typeof import('./fabric-backup/api')>()),
  ...fabric,
}));
vi.mock('./fabric-setup/api', () => readiness);
vi.mock('./fabric-backup/FabricBackupSection', () => ({ FabricBackupSection: () => null }));
// The real wizard is covered in FabricBackupSection.spec; here only how the setup dialog starts and ends it.
vi.mock('./fabric-backup/RestoreWizard', () => ({
  RestoreWizard: ({ onClose, onRestored }: { onClose: () => void; onRestored: (next: FabricBackupStatus) => void }) => (
    <div data-cy="matter-restore-wizard">
      <button type="button" onClick={() => onRestored(restoredStatus)}>
        Mock restore
      </button>
      <button type="button" onClick={onClose}>
        Mock close
      </button>
    </div>
  ),
}));

configure({ testIdAttribute: 'data-cy' });

const READ = 'matter.devices.read';
const COMMISSION = 'matter.devices.commission';
const facts = { fabricId: 'FAB-1', rootCertFingerprint: 'AA:BB', fabricGeneration: 1, storageInstanceId: 'stor-1' };
const noFacts = { fabricId: null, rootCertFingerprint: null, fabricGeneration: null, storageInstanceId: null };
const actions = {
  canCreateFabric: false,
  canBackup: false,
  canRestore: true,
  canAcceptSidecar: false,
  canStartNew: false,
};
const noFabric: FabricBackupStatus = {
  sidecar: { reachable: true, state: 'uninitialized', reason: null, ...noFacts },
  recorded: null,
  recovery: { required: false, mismatch: null },
  recoveryKey: { present: false, keyId: null, createdAt: null, acknowledged: false },
  backups: { lastSuccessfulAt: null, lastAttempt: null, nextScheduledAt: null, retention: 7, stored: [] },
  actions: { ...actions, canCreateFabric: true },
};
const ready: FabricBackupStatus = {
  ...noFabric,
  sidecar: { reachable: true, state: 'initialized', reason: null, ...facts },
  recorded: facts,
  recoveryKey: { present: true, keyId: 'KEY1', createdAt: '2026-11-30T10:00:00.000Z', acknowledged: false },
  actions: { ...actions, canBackup: true },
};
const inRecovery: FabricBackupStatus = {
  ...ready,
  recovery: { required: true, mismatch: 'sidecar_uninitialized' },
  sidecar: { reachable: true, state: 'uninitialized', reason: null, ...noFacts },
  actions: { ...actions, canStartNew: true },
};
const restoredStatus: FabricBackupStatus = {
  sidecar: {
    reachable: true,
    state: 'initialized',
    reason: null,
    fabricId: 'FAB-1',
    rootCertFingerprint: 'AA:BB',
    fabricGeneration: 1,
    storageInstanceId: 'stor-1',
  },
  recorded: { fabricId: 'FAB-1', rootCertFingerprint: 'AA:BB', fabricGeneration: 1, storageInstanceId: 'stor-1' },
  recovery: { required: false, mismatch: null },
  recoveryKey: { present: true, keyId: 'KEY1', createdAt: '2026-11-30T10:00:00.000Z', acknowledged: true },
  backups: { lastSuccessfulAt: null, lastAttempt: null, nextScheduledAt: null, retention: 7, stored: [] },
  actions: { canCreateFabric: false, canBackup: true, canRestore: true, canAcceptSidecar: false, canStartNew: false },
};
const reveal = { keyId: 'KEY1', key: 'ABCD-EFGH-IJKL-MNOP', createdAt: '2026-11-30T10:00:00.000Z' };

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
  fabric.getFabricStatus.mockResolvedValue(noFabric);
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

  it('sets up a fabric from Commissioning without leaving it, creating only after the confirmation', async () => {
    const user = userEvent.setup();
    renderMatter('/matter/commissioning');
    const gate = await screen.findByTestId('matter-commissioning-no-fabric');
    expectNoCodeInput();
    expect(screen.getByTestId('matter-commissioning-steps')).toBeInTheDocument();

    await user.click(within(gate).getByRole('button', { name: 'Set up Matter' }));
    const dialog = await screen.findByTestId('matter-fabric-setup-dialog');
    expect(dialog).toHaveTextContent(/secure Matter network of your Attraccess installation/);
    expect(dialog).toHaveTextContent(/Every device you add joins the fabric/);
    // The glossary line already defines the fabric; the dialog text must not define it a second time.
    expect(dialog.textContent?.match(/The fabric is/g)).toHaveLength(1);
    expect(await within(dialog).findByRole('button', { name: 'Restore from backup' })).toBeEnabled();
    await user.click(within(dialog).getByRole('button', { name: 'Set up new' }));
    expect(fabric.createFabric).not.toHaveBeenCalled();

    fabric.createFabric.mockResolvedValue({ status: ready, recoveryKey: reveal });
    fabric.acknowledgeRecoveryKey.mockResolvedValue({
      ...ready,
      recoveryKey: { ...ready.recoveryKey, acknowledged: true },
    });
    await user.click(within(dialog).getByRole('button', { name: 'Create' }));
    expect(fabric.createFabric).toHaveBeenCalledTimes(1);

    // The key must be saved before anything closes; the page behind already knows the fabric exists.
    const keyModal = await screen.findByTestId('matter-key-modal');
    expect(within(keyModal).getByTestId('matter-term-recoveryKey-short')).toHaveTextContent(
      'The recovery key encrypts the fabric backups.',
    );
    expect(within(keyModal).getByText('ABCD-EFGH-IJKL-MNOP')).toBeInTheDocument();
    expect(within(keyModal).getByRole('button', { name: 'Done' })).toBeDisabled();
    await user.click(within(keyModal).getByRole('checkbox'));
    await user.click(within(keyModal).getByRole('button', { name: 'Done' }));
    await waitFor(() => expect(fabric.acknowledgeRecoveryKey).toHaveBeenCalledWith('KEY1'));
    await waitFor(() => expect(screen.queryByTestId('matter-key-modal')).not.toBeInTheDocument());

    expect(screen.getByTestId('location')).toHaveTextContent('/matter/commissioning');
    expect(await screen.findByTestId('matter-prepare-step')).toBeInTheDocument();
    expect(screen.queryByTestId('matter-commissioning-no-fabric')).not.toBeInTheDocument();
    expect(screen.queryByTestId('matter-fabric-setup-banner')).not.toBeInTheDocument();
  });

  it('creates nothing when the dialog is closed before the confirmation', async () => {
    const user = userEvent.setup();
    renderMatter('/matter/devices');
    const banner = await screen.findByTestId('matter-fabric-setup-banner');
    await user.click(within(banner).getByRole('button', { name: 'Set up Matter' }));
    const dialog = await screen.findByTestId('matter-fabric-setup-dialog');
    await user.click(await within(dialog).findByRole('button', { name: 'Set up new' }));
    await user.click(within(dialog).getByRole('button', { name: 'Back' }));
    await user.click(within(dialog).getByRole('button', { name: 'Cancel' }));
    await waitFor(() => expect(screen.queryByTestId('matter-fabric-setup-dialog')).not.toBeInTheDocument());
    expect(fabric.createFabric).not.toHaveBeenCalled();
    expect(screen.getByTestId('matter-fabric-setup-banner')).toBeInTheDocument();
  });

  it('closes without a key step when a recovery key existed already', async () => {
    const user = userEvent.setup();
    fabric.createFabric.mockResolvedValue({ status: ready, recoveryKey: null });
    renderMatter('/matter/commissioning');
    await user.click(await screen.findByTestId('matter-commissioning-setup-open'));
    await user.click(await screen.findByRole('button', { name: 'Set up new' }));
    await user.click(screen.getByRole('button', { name: 'Create' }));
    expect(await screen.findByTestId('matter-prepare-step')).toBeInTheDocument();
    expect(screen.queryByTestId('matter-key-modal')).not.toBeInTheDocument();
    expect(screen.queryByTestId('matter-fabric-setup-dialog')).not.toBeInTheDocument();
  });

  it('opens the restore wizard from the dialog, and disables "Set up new" when the backend does not allow it', async () => {
    const user = userEvent.setup();
    fabric.getFabricStatus.mockResolvedValue({ ...noFabric, actions: { ...actions, canCreateFabric: false } });
    renderMatter('/matter/commissioning');
    await user.click(await screen.findByTestId('matter-commissioning-setup-open'));
    const dialog = await screen.findByTestId('matter-fabric-setup-dialog');
    expect(await within(dialog).findByRole('button', { name: 'Set up new' })).toBeDisabled();
    await user.click(within(dialog).getByRole('button', { name: 'Restore from backup' }));
    expect(await screen.findByTestId('matter-restore-wizard')).toBeInTheDocument();
    expect(fabric.createFabric).not.toHaveBeenCalled();
  });

  it('goes back to the choice when the restore is cancelled', async () => {
    const user = userEvent.setup();
    renderMatter('/matter/commissioning');
    await user.click(await screen.findByTestId('matter-commissioning-setup-open'));
    await user.click(await screen.findByRole('button', { name: 'Restore from backup' }));
    const loaded = fabric.getFabricStatus.mock.calls.length;
    await user.click(await screen.findByRole('button', { name: 'Mock close' }));
    expect(await screen.findByRole('button', { name: 'Set up new' })).toBeInTheDocument();
    // What is possible may have changed (a failed restore): the choice follows a fresh status.
    expect(fabric.getFabricStatus.mock.calls.length).toBeGreaterThan(loaded);
    expect(screen.getByTestId('matter-commissioning-no-fabric')).toBeInTheDocument();
  });

  it('returns to Commissioning with the flow after a restore', async () => {
    const user = userEvent.setup();
    renderMatter('/matter/commissioning');
    await user.click(await screen.findByTestId('matter-commissioning-setup-open'));
    await user.click(await screen.findByRole('button', { name: 'Restore from backup' }));
    await user.click(await screen.findByRole('button', { name: 'Mock restore' }));
    await user.click(screen.getByRole('button', { name: 'Mock close' }));
    await waitFor(() => expect(screen.queryByTestId('matter-fabric-setup-dialog')).not.toBeInTheDocument());
    expect(screen.queryByTestId('matter-restore-wizard')).not.toBeInTheDocument();
    expect(screen.getByTestId('location')).toHaveTextContent('/matter/commissioning');
    expect(await screen.findByTestId('matter-prepare-step')).toBeInTheDocument();
    expect(fabric.createFabric).not.toHaveBeenCalled();
  });

  it('shows a failed create in the dialog, with no key and no fabric', async () => {
    const user = userEvent.setup();
    fabric.createFabric.mockRejectedValue(new Error('boom'));
    renderMatter('/matter/commissioning');
    await user.click(await screen.findByTestId('matter-commissioning-setup-open'));
    await user.click(await screen.findByRole('button', { name: 'Set up new' }));
    await user.click(screen.getByRole('button', { name: 'Create' }));
    expect(await screen.findByText('The fabric could not be created')).toBeInTheDocument();
    expect(screen.getByTestId('matter-fabric-setup-dialog')).toBeInTheDocument();
    expect(screen.queryByTestId('matter-key-modal')).not.toBeInTheDocument();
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

describe('a fabric that needs recovery', () => {
  it('never offers "Set up new", and leads to the recovery on Infrastructure', async () => {
    const user = userEvent.setup();
    readiness.getCommissioningReadiness.mockResolvedValue({ state: 'recovery_required' });
    fabric.getFabricStatus.mockResolvedValue(inRecovery);
    renderMatter('/matter/commissioning');
    const notice = await screen.findByTestId('matter-commissioning-recovery');
    expect(screen.getAllByText('Matter needs recovery')).toHaveLength(1);
    expect(screen.queryByRole('button', { name: 'Set up Matter' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Set up new' })).not.toBeInTheDocument();
    expectNoCodeInput();
    await user.click(within(notice).getByRole('button', { name: 'Open recovery' }));
    expect(screen.getByTestId('location')).toHaveTextContent('/matter/infrastructure');
    cleanup();
    renderMatter('/matter/devices');
    const banner = await screen.findByTestId('matter-fabric-recovery-banner');
    expect(within(banner).getByRole('button', { name: 'Open recovery' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Set up Matter' })).not.toBeInTheDocument();
  });

  it('tells a commission-only user to ask an administrator, with no way into Infrastructure', async () => {
    signIn(COMMISSION, 'thread.network.read');
    readiness.getCommissioningReadiness.mockResolvedValue({ state: 'recovery_required' });
    renderMatter('/matter/commissioning');
    expect(await screen.findByTestId('matter-commissioning-recovery-ask-admin')).toHaveTextContent(
      'Manage Matter devices',
    );
    expect(screen.queryByRole('button', { name: 'Open recovery' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Open Infrastructure' })).not.toBeInTheDocument();
    expectNoCodeInput();
  });

  it('sends a reader without manage to Infrastructure, not to a recovery panel they cannot see', async () => {
    signIn(READ, COMMISSION);
    readiness.getCommissioningReadiness.mockResolvedValue({ state: 'recovery_required' });
    renderMatter('/matter/devices');
    const banner = await screen.findByTestId('matter-fabric-recovery-banner');
    expect(within(banner).getByTestId('matter-fabric-recovery-banner-ask-admin')).toBeInTheDocument();
    expect(within(banner).getByRole('button', { name: 'Open Infrastructure' })).toBeInTheDocument();
    expect(within(banner).queryByRole('button', { name: 'Open recovery' })).not.toBeInTheDocument();
  });

  it('treats an empty sidecar the backend will not create on as recovery, for a reader', async () => {
    signIn(READ);
    fabric.getFabricStatus.mockResolvedValue({ ...noFabric, actions: { ...actions, canCreateFabric: false } });
    renderMatter('/matter/devices');
    expect(await screen.findByTestId('matter-fabric-recovery-banner-ask-admin')).toBeInTheDocument();
    expect(screen.queryByTestId('matter-fabric-setup-banner')).not.toBeInTheDocument();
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
    expect(screen.queryByTestId('matter-fabric-recovery-banner')).not.toBeInTheDocument();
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
