// @vitest-environment jsdom
// The guided fabric setup (ATT-1464): the readiness gate on Commissioning, the page banner and the setup dialog.
import '@testing-library/jest-dom/vitest';
import { cleanup, configure, screen, waitFor, within } from '@testing-library/react';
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
  it('shows the setup banner on a tab other than Infrastructure, and not on Infrastructure', async () => {
    renderMatter('/matter/devices');
    const banner = await screen.findByTestId('matter-fabric-setup-banner');
    expect(screen.getByText('Set up Matter first')).toBeInTheDocument();
    expect(within(banner).getByRole('button', { name: 'Set up Matter' })).toBeInTheDocument();
    cleanup();
    renderMatter('/matter/infrastructure');
    await screen.findByTestId('matter-infrastructure-tab');
    await waitFor(() => expect(readiness.getCommissioningReadiness).toHaveBeenCalled());
    expect(screen.queryByTestId('matter-fabric-setup-banner')).not.toBeInTheDocument();
  });

  it('sets up a fabric from Commissioning without leaving it, creating only after the confirmation', async () => {
    const user = userEvent.setup();
    renderMatter('/matter/commissioning');
    const gate = await screen.findByTestId('matter-commissioning-no-fabric');
    expectNoCodeInput();
    expect(screen.getByTestId('matter-commissioning-steps')).toBeInTheDocument();

    await user.click(within(gate).getByRole('button', { name: 'Set up Matter' }));
    const dialog = await screen.findByTestId('matter-fabric-setup-dialog');
    expect(dialog).toHaveTextContent(/secure Matter network identity/);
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
});

describe('users who may not set up Matter', () => {
  it('tells a reader with the commission key who has to set it up, with no setup button and no code input', async () => {
    signIn(READ, COMMISSION);
    renderMatter('/matter/commissioning');
    expect(await screen.findByTestId('matter-commissioning-setup-ask-admin')).toHaveTextContent(
      'Manage Matter devices',
    );
    expect(screen.getByTestId('matter-fabric-setup-banner-ask-admin')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Set up Matter' })).not.toBeInTheDocument();
    expectNoCodeInput();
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
    expect(screen.getByTestId('matter-fabric-recovery-banner')).toBeInTheDocument();
    expect(screen.getAllByText('Matter needs recovery')).toHaveLength(2);
    expect(screen.queryByRole('button', { name: 'Set up Matter' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Set up new' })).not.toBeInTheDocument();
    expectNoCodeInput();
    await user.click(within(notice).getByRole('button', { name: 'Open recovery' }));
    expect(screen.getByTestId('location')).toHaveTextContent('/matter/infrastructure');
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
});
