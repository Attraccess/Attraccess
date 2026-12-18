// @vitest-environment jsdom
// The fabric on Infrastructure and the storage on Health: what is shown, and that nothing about backups is.
import '@testing-library/jest-dom/vitest';
import { cleanup, configure, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { MatterApiError } from './matterApi';
import { emptyFabric, fabricStatus, nodeList, status } from './test-utils/fixtures';
import { ALL_KEYS, renderMatter, signIn } from './test-utils/renderMatter';

const api = vi.hoisted(() => ({ getSettings: vi.fn(), getStatus: vi.fn() }));
const fabric = vi.hoisted(() => ({ getFabricStatus: vi.fn(), createFabric: vi.fn() }));
const devices = vi.hoisted(() => ({ listNodes: vi.fn() }));
vi.mock('./api', () => api);
vi.mock('./devices/api', async (original) => ({ ...(await original<typeof import('./devices/api')>()), ...devices }));
vi.mock('./fabric/api', () => fabric);
vi.mock('./fabric-setup/api', () => ({ getCommissioningReadiness: vi.fn().mockResolvedValue({ state: 'ready' }) }));

configure({ testIdAttribute: 'data-cy' });

const UNKNOWN = { state: 'unknown' as const, fabricId: null, rootCertFingerprint: null };

beforeEach(() => {
  signIn(...ALL_KEYS);
  api.getStatus.mockResolvedValue(status());
  api.getSettings.mockResolvedValue(null);
  fabric.getFabricStatus.mockResolvedValue(fabricStatus());
  devices.listNodes.mockResolvedValue(nodeList());
});

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

describe('the fabric section', () => {
  it('shows the fabric ID, the root certificate fingerprint and the storage state', async () => {
    const user = userEvent.setup();
    renderMatter('/settings?matterTab=network');
    const card = await screen.findByTestId('matter-fabric-status');
    expect(within(card).getByTestId('matter-fabric-id')).toHaveTextContent('42');
    expect(within(card).getByTestId('matter-storage-state')).toHaveTextContent('Storage attached');
    const fingerprint = within(card).getByTestId('matter-fabric-fingerprint');
    expect(fingerprint).toHaveTextContent('ab:cd:ef:01:23:4…');
    await user.click(within(card).getByTestId('matter-fabric-fingerprint-toggle'));
    expect(fingerprint).toHaveTextContent('ab:cd:ef:01:23:45:67:89:ab:cd:ef');
  });

  it('warns strongly that deleting the plugin data destroys the fabric, and points to the database backup', async () => {
    signIn('matter.devices.read');
    renderMatter('/settings?matterTab=network');
    const warning = await screen.findByTestId('matter-uninstall-warning');
    expect(screen.getByText("Deleting the Matter plugin's data destroys the fabric")).toBeInTheDocument();
    expect(warning).toHaveTextContent('every device then needs a factory reset');
    // Every install type keeps its data on uninstall unless the administrator deletes it too.
    expect(warning).toHaveTextContent('Uninstalling the plugin keeps its data, and so the fabric');
    expect(warning).toHaveTextContent('Disabling or upgrading the plugin keeps the fabric.');
    expect(screen.getByTestId('matter-fabric-backup-hint')).toHaveTextContent('Back up the Attraccess database');
  });

  it('has no backup, restore or recovery key anywhere', async () => {
    renderMatter('/settings?matterTab=network');
    await screen.findByTestId('matter-fabric-status');
    const section = screen.getByTestId('matter-fabric-section');
    expect(section).not.toHaveTextContent(/recovery|restore|download|sidecar's fabric/i);
    expect(
      within(section).queryByRole('button', { name: /back ?up|restore|recover|download|rotate|accept/i }),
    ).not.toBeInTheDocument();
  });

  it('offers the setup only while there is no fabric', async () => {
    fabric.getFabricStatus.mockResolvedValue(emptyFabric());
    renderMatter('/settings?matterTab=network');
    expect(await screen.findByTestId('matter-fabric-setup-card-open')).toBeInTheDocument();
    expect(screen.queryByTestId('matter-fabric-id')).not.toBeInTheDocument();
  });

  it.each([
    ['owned_elsewhere', 'Another Attraccess instance holds the storage'],
    ['insecure_transport', 'Matter needs TLS or a sidecar on this machine'],
    ['detached', 'Matter is paused'],
    ['attaching', 'Matter is paused'],
    ['failed', 'could not start from the storage'],
  ] as const)('explains the storage state %s', async (storage, text) => {
    fabric.getFabricStatus.mockResolvedValue(fabricStatus({ storage, fabric: UNKNOWN }));
    renderMatter('/settings?matterTab=network');
    expect(await screen.findByTestId('matter-storage-text')).toHaveTextContent(text);
  });

  it('says when the status cannot be loaded, showing no old one', async () => {
    fabric.getFabricStatus.mockRejectedValue(new MatterApiError('', 503, 'sidecar_unavailable'));
    renderMatter('/settings?matterTab=network');
    expect(await screen.findByTestId('matter-fabric-error')).toHaveTextContent('sidecar cannot be reached');
    expect(screen.queryByTestId('matter-fabric-status')).not.toBeInTheDocument();
  });
});

describe('the Health tab', () => {
  it('shows the storage state and no backup or reconciliation card', async () => {
    fabric.getFabricStatus.mockResolvedValue(fabricStatus({ storage: 'owned_elsewhere', fabric: UNKNOWN }));
    renderMatter('/matter/health');
    expect(await screen.findByTestId('matter-health-storage-text')).toHaveTextContent('Another Attraccess instance');
    expect(screen.getByTestId('matter-health-storage')).toHaveAttribute('data-level', 'danger');
    expect(screen.getByTestId('matter-health-connection')).toBeInTheDocument();
    expect(screen.queryByTestId('matter-health-backup')).not.toBeInTheDocument();
    expect(screen.queryByTestId('matter-health-reconciliation')).not.toBeInTheDocument();
  });
});
