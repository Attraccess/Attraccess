// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest';
import { act, cleanup, configure, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { matterDeviceUi } from './deviceui/matterDeviceUi';
import { FABRIC_POLL_MS } from './fabric/useFabricStatus';
import { emptyFabric, fabricStatus, node, nodeList, status } from './test-utils/fixtures';
import { ALL_KEYS, renderMatter, signIn } from './test-utils/renderMatter';

const api = vi.hoisted(() => ({
  getSettings: vi.fn(),
  getStatus: vi.fn(),
  saveSettings: vi.fn(),
  removeSettings: vi.fn(),
  reconnect: vi.fn(),
}));
const devices = vi.hoisted(() => ({ listNodes: vi.fn() }));
const fabric = vi.hoisted(() => ({ getFabricStatus: vi.fn() }));
vi.mock('./api', () => api);
vi.mock('./devices/api', async (original) => ({ ...(await original<typeof import('./devices/api')>()), ...devices }));
vi.mock('./fabric/api', () => fabric);

configure({ testIdAttribute: 'data-cy' });

const iso = (msAgo: number) => new Date(Date.now() - msAgo).toISOString();
const DAY = 24 * 60 * 60 * 1000;

const where = () => screen.getByTestId('location');

beforeEach(() => {
  signIn(...ALL_KEYS);
  api.getStatus.mockResolvedValue(status());
  api.getSettings.mockResolvedValue(null);
  devices.listNodes.mockResolvedValue(nodeList());
  fabric.getFabricStatus.mockResolvedValue(fabricStatus());
});

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

describe('Thread Network', () => {
  it('says Thread is not set up and why, from what the sidecar reports', async () => {
    renderMatter('/matter/thread');
    const empty = await screen.findByTestId('matter-thread-empty');
    expect(empty).toHaveTextContent('Thread is not set up');
    await waitFor(() =>
      expect(within(empty).getByTestId('matter-family-notice-thread')).toHaveTextContent(
        /does not report "Thread" as available/,
      ),
    );
  });

  it('says it is unknown while the sidecar is not connected', async () => {
    api.getStatus.mockResolvedValue(status({ state: 'degraded', reason: 'unavailable', capabilities: null }));
    renderMatter('/matter/thread');
    await waitFor(() =>
      expect(screen.getByTestId('matter-family-notice-thread')).toHaveTextContent(
        /sidecar is not connected, so its "Thread" support is unknown/,
      ),
    );
  });

  it('says a later plugin version brings it when the sidecar already supports it', async () => {
    api.getStatus.mockResolvedValue(
      status({ capabilities: { capabilities: [{ family: 'thread', available: true }] } }),
    );
    renderMatter('/matter/thread');
    await waitFor(() =>
      expect(screen.getByTestId('matter-family-notice-thread')).toHaveTextContent(
        /supports "Thread", but this plugin version does not use it yet/,
      ),
    );
  });

  it('gives coexistence guidance with a docs link and a placeholder for each section, without inputs', async () => {
    renderMatter('/matter/thread');
    expect(await screen.findByTestId('matter-thread-coexistence')).toHaveTextContent(/Zigbee and Thread on 2\.4 GHz/);
    expect(screen.getByTestId('matter-thread-docs')).toBeInTheDocument();
    for (const section of ['dataset', 'borderRouters', 'rcps', 'smlight']) {
      expect(screen.getByTestId(`matter-thread-${section}`)).toBeInTheDocument();
    }
    expect(screen.queryAllByRole('textbox')).toHaveLength(0);
  });

  it('links the docs in a new tab', async () => {
    renderMatter('/matter/thread');
    const link = await screen.findByRole('link', { name: /Read the documentation/ });
    expect(link).toHaveAttribute('href', 'https://docs.attraccess.com/#/en/plugins/matter/admin-ui');
    expect(link).toHaveAttribute('target', '_blank');
    expect(link).toHaveAttribute('rel', 'noopener noreferrer');
    expect(link).toHaveAttribute('data-cy', 'matter-thread-docs');
  });
});

describe('Commissioning', () => {
  it('explains the steps and is not available yet, without any input that pretends to work', async () => {
    renderMatter('/devices/new/matter');
    const tab = await screen.findByTestId('matter-commissioning-tab');
    expect(await within(tab).findByTestId('matter-commissioning-empty')).toHaveTextContent(
      'Adding devices is not available yet',
    );
    const steps = within(tab).getByTestId('matter-commissioning-steps');
    expect(
      within(steps)
        .getAllByRole('listitem')
        .map((step) => step.textContent),
    ).toEqual([expect.stringContaining('Code'), expect.stringContaining('Adding'), expect.stringContaining('Name')]);
    // The same steps as the flow, nothing about claiming or about keeping the device close to the sidecar (it is on
    // the network).
    expect(steps).not.toHaveTextContent(/claim|close to the Matter sidecar/);
    expect(within(tab).queryAllByRole('textbox')).toHaveLength(0);
    expect(within(tab).queryAllByRole('button')).toHaveLength(0);
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    await waitFor(() =>
      expect(screen.getByTestId('matter-family-notice-commissioning')).toHaveTextContent(
        /does not report "Commissioning"/,
      ),
    );
  });

  it('is only offered to users with the commission permission', () => {
    const [option] = matterDeviceUi('en').kinds;
    const auth = (...effectivePermissions: string[]) => ({ authToken: '', user: {} as never, effectivePermissions });
    expect(option.isVisible?.(auth('matter.devices.read', 'matter.devices.manage'))).toBe(false);
    expect(option.isVisible?.(auth('matter.devices.commission'))).toBe(true);
    expect(option.isVisible?.(null)).toBe(false);
  });
});

describe('Software Updates', () => {
  it('lists the current software of every device and says update discovery comes with OTA', async () => {
    devices.listNodes.mockResolvedValue(
      nodeList(
        node('1', { nodeLabel: 'Lamp' }),
        node('2', { identity: { ...node('2').identity, softwareVersionString: null, softwareVersion: 9 } }),
      ),
    );
    renderMatter('/matter/updates');
    expect(await screen.findByTestId('matter-updates-empty')).toHaveTextContent(
      'Update discovery is not available yet',
    );
    const rows = await screen.findAllByTestId('matter-software-row');
    expect(rows.map((row) => row.textContent)).toEqual([
      expect.stringMatching(/Lamp.*1\.0\.3.*Hardware 2/),
      expect.stringMatching(/Plug \(2\).*9/),
    ]);
    expect(screen.getByTestId('matter-family-notice-ota')).toBeInTheDocument();
    // No approve or apply control until OTA exists.
    expect(screen.queryByRole('button', { name: /approve|apply|update now/i })).not.toBeInTheDocument();
  });

  it('has its own error and empty states', async () => {
    devices.listNodes.mockRejectedValue(new Error('down'));
    renderMatter('/matter/updates');
    expect(await screen.findByTestId('matter-software-error')).toHaveTextContent('down');
    expect(screen.getByTestId('matter-updates-empty')).toBeInTheDocument();
  });
});

describe('Health', () => {
  it('shows a healthy installation without fix links', async () => {
    renderMatter('/matter/health');
    await screen.findByTestId('matter-health-tab');
    await waitFor(() => expect(screen.getByTestId('matter-health-connection')).toHaveAttribute('data-level', 'ok'));
    await waitFor(() => expect(screen.getByTestId('matter-health-fabric')).toHaveAttribute('data-level', 'ok'));
    expect(screen.getByTestId('matter-health-storage')).toHaveAttribute('data-level', 'ok');
    expect(screen.getByTestId('matter-health-compatibility')).toHaveAttribute('data-level', 'ok');
    expect(screen.getByTestId('matter-health-versions')).toHaveTextContent(
      'Sidecar 0.4.0-alpha.0, matter.js 0.18.2, wire version 1.',
    );
    expect(screen.queryByTestId('matter-health-connection-fix')).not.toBeInTheDocument();
  });

  it.each([
    ['unauthorized', 'danger'],
    ['incompatible', 'danger'],
    ['misconfigured', 'danger'],
  ] as const)('rates %s as %s, like the banner and the status card', async (reason, level) => {
    api.getStatus.mockResolvedValue(status({ state: 'degraded', reason }));
    renderMatter('/matter/health');
    const card = await screen.findByTestId('matter-health-connection');
    await waitFor(() => expect(card).toHaveAttribute('data-level', level));
    expect(screen.getByTestId('matter-degraded-banner')).toBeInTheDocument();
  });

  it('shows a spinner, and no level or fix link, while a card loads', async () => {
    fabric.getFabricStatus.mockReturnValue(new Promise(() => undefined));
    renderMatter('/matter/health');
    for (const card of ['matter-health-fabric', 'matter-health-storage']) {
      const element = await screen.findByTestId(card);
      expect(element).toHaveAttribute('data-level', 'loading');
      expect(within(element).getByTestId(`${card}-loading`)).toBeInTheDocument();
      expect(within(element).queryByTestId(`${card}-level`)).not.toBeInTheDocument();
      expect(within(element).queryByTestId(`${card}-fix`)).not.toBeInTheDocument();
    }
  });

  it('reads the fabric status again while open', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    try {
      renderMatter('/matter/health');
      await waitFor(() => expect(screen.getByTestId('matter-health-fabric')).toHaveAttribute('data-level', 'ok'));
      const calls = fabric.getFabricStatus.mock.calls.length;
      await act(async () => void (await vi.advanceTimersByTimeAsync(FABRIC_POLL_MS)));
      expect(fabric.getFabricStatus.mock.calls.length).toBeGreaterThan(calls);
    } finally {
      vi.useRealTimers();
    }
  });

  it('shows the connection details of a degraded sidecar and links to where it is fixed', async () => {
    const user = userEvent.setup();
    api.getStatus.mockResolvedValue(
      status({
        state: 'degraded',
        reason: 'unavailable',
        nextRetryAt: iso(-60_000),
        lastError: { code: 'sidecar_unavailable', message: 'x', correlationId: 'corr-1' },
      }),
    );
    renderMatter('/matter/health');
    const card = await screen.findByTestId('matter-health-connection');
    // `unavailable` usually heals by itself: a warning here, as in the banner and on Infrastructure.
    await waitFor(() => expect(card).toHaveAttribute('data-level', 'warning'));
    expect(within(card).getByTestId('matter-health-last-error')).toHaveTextContent('sidecar_unavailable');
    expect(within(card).getByTestId('matter-health-last-error')).toHaveTextContent('corr-1');
    expect(within(card).getByTestId('matter-health-next-retry')).toBeInTheDocument();
    await user.click(within(card).getByTestId('matter-health-connection-fix'));
    expect(where()).toHaveTextContent('/settings?matterTab=infrastructure');
  });

  it('labels versions as last known while the sidecar is not connected, and flags an incompatible one', async () => {
    api.getStatus.mockResolvedValue(status({ state: 'degraded', reason: 'incompatible' }));
    renderMatter('/matter/health');
    await waitFor(() =>
      expect(screen.getByTestId('matter-health-compatibility')).toHaveAttribute('data-level', 'danger'),
    );
    expect(screen.getByTestId('matter-health-versions')).toHaveTextContent(/^Last known:/);
  });

  it.each([
    [fabricStatus({ connected: false }), 'unknown', 'Sidecar unreachable'],
    [emptyFabric(), 'warning', 'No fabric yet'],
  ])('summarizes the fabric (%#)', async (answer, level, label) => {
    fabric.getFabricStatus.mockResolvedValue(answer);
    renderMatter('/matter/health');
    const card = await screen.findByTestId('matter-health-fabric');
    await waitFor(() => expect(card).toHaveAttribute('data-level', level));
    expect(within(card).getByTestId('matter-health-fabric-level')).toHaveTextContent(label);
    expect(within(card).getByTestId('matter-health-fabric-fix')).toBeInTheDocument();
  });

  it('shows which feature families the sidecar reports', async () => {
    renderMatter('/matter/health');
    await waitFor(() =>
      expect(screen.getByTestId('matter-capability-inventory')).toHaveAttribute('data-availability', 'available'),
    );
    expect(screen.getByTestId('matter-capability-thread')).toHaveAttribute('data-availability', 'unavailable');
    expect(screen.getByTestId('matter-capability-ota')).toHaveTextContent('Updates (OTA): not available');
  });

  it('shows errors of one card without blanking the others', async () => {
    fabric.getFabricStatus.mockRejectedValue(new Error('fabric down'));
    devices.listNodes.mockRejectedValue(new Error('nodes down'));
    renderMatter('/matter/health');
    expect(await screen.findByTestId('matter-health-fabric-error')).toHaveTextContent('fabric down');
    expect(screen.getByTestId('matter-health-storage-error')).toHaveTextContent('fabric down');
    expect(await screen.findByTestId('matter-health-devices-error')).toHaveTextContent('nodes down');
    await waitFor(() => expect(screen.getByTestId('matter-health-connection')).toHaveAttribute('data-level', 'ok'));
  });

  it('shows the Thread card, and only it, to a Thread-only user', async () => {
    signIn('thread.network.read');
    const user = userEvent.setup();
    renderMatter('/matter/health');
    const card = await screen.findByTestId('matter-health-thread');
    expect(card).toHaveTextContent('Thread health');
    await user.click(within(card).getByTestId('matter-health-thread-fix'));
    expect(where()).toHaveTextContent('/settings?matterTab=thread');
  });

  it('shows a Matter-only user no Thread section', async () => {
    signIn('matter.devices.read');
    renderMatter('/matter/health');
    await screen.findByTestId('matter-health-connection');
    expect(screen.queryByTestId('matter-health-thread')).not.toBeInTheDocument();
  });
});

describe('Infrastructure', () => {
  it('holds the status card and the settings form (manage), and shows no secret', async () => {
    api.getSettings.mockResolvedValue({
      url: 'https://matter.example.com',
      credentialConfigured: true,
      credentialUpdatedAt: iso(DAY),
      caCertificate: null,
      updatedAt: iso(DAY),
      source: 'settings',
      deploymentTrust: null,
      deploymentProblem: null,
    });
    renderMatter('/matter/infrastructure');
    expect(await screen.findByTestId('matter-status-card')).toBeInTheDocument();
    expect(await screen.findByTestId('matter-settings')).toBeInTheDocument();
    expect(screen.getByTestId('matter-credential-configured')).toBeInTheDocument();
    expect(screen.queryByLabelText(/^Token/)).not.toBeInTheDocument();
    expect(screen.queryByTestId('matter-settings-deployment')).not.toBeInTheDocument();
  });

  it('shows settings the deployment provides read-only, says why, and disables every change', async () => {
    api.getSettings.mockResolvedValue({
      url: 'https://host.docker.internal:8581',
      credentialConfigured: true,
      credentialUpdatedAt: null,
      caCertificate: null,
      updatedAt: null,
      source: 'deployment',
      deploymentTrust: 'derived',
      deploymentProblem: null,
    });
    renderMatter('/matter/infrastructure');
    expect(await screen.findByTestId('matter-settings-deployment')).toBeInTheDocument();
    expect(screen.queryByTestId('matter-settings')).not.toBeInTheDocument();
    expect(screen.getByTestId('matter-settings-deployment-notice')).toHaveTextContent(
      /environment sets the sidecar connection .* restart Attraccess/,
    );
    expect(screen.getByTestId('matter-url-readonly')).toHaveValue('https://host.docker.internal:8581');
    expect(screen.getByTestId('matter-url-readonly')).toHaveAttribute('readonly');
    expect(screen.getByTestId('matter-credential-deployment')).toHaveTextContent('Token: set by the deployment');
    expect(screen.getByTestId('matter-trust-deployment')).toHaveTextContent(/derives from the token/);
    expect(screen.queryByTestId('matter-ca-readonly')).not.toBeInTheDocument();
    for (const id of ['matter-save', 'matter-remove', 'matter-replace-credential'])
      expect(screen.getByTestId(id)).toBeDisabled();
    expect(screen.queryByTestId('matter-settings-deployment-problem')).not.toBeInTheDocument();
    expect(screen.queryByLabelText(/^Token/)).not.toBeInTheDocument();
    await userEvent.click(screen.getByTestId('matter-save'));
    expect(api.saveSettings).not.toHaveBeenCalled();
    expect(api.removeSettings).not.toHaveBeenCalled();
  });

  it('shows what is wrong with the deployment settings', async () => {
    api.getSettings.mockResolvedValue({
      url: 'http://matter.lan:8581',
      credentialConfigured: false,
      credentialUpdatedAt: null,
      caCertificate: null,
      updatedAt: null,
      source: 'deployment',
      // As the API sends it: no trust while a variable is wrong.
      deploymentTrust: null,
      deploymentProblem: 'MATTER_SIDECAR_URL: plain http is only allowed to a loopback address; use https.',
    });
    renderMatter('/matter/infrastructure');
    expect(await screen.findByTestId('matter-settings-deployment-problem')).toHaveTextContent(
      'MATTER_SIDECAR_URL: plain http is only allowed',
    );
    expect(screen.getByTestId('matter-credential-deployment')).toHaveTextContent('not in use');
    // A LAN address over plain HTTP is not "the same host": with a problem no trust is claimed.
    expect(screen.queryByTestId('matter-trust-deployment')).not.toBeInTheDocument();
  });

  it('names plain HTTP to this machine for the development setup', async () => {
    api.getSettings.mockResolvedValue({
      url: 'http://127.0.0.1:8581',
      credentialConfigured: true,
      credentialUpdatedAt: null,
      caCertificate: null,
      updatedAt: null,
      source: 'deployment',
      deploymentTrust: 'none',
      deploymentProblem: null,
    });
    renderMatter('/matter/infrastructure');
    expect(await screen.findByTestId('matter-trust-deployment')).toHaveTextContent('plain HTTP to this machine');
  });

  it('points a rejected token to the deployment variables instead of the locked form', async () => {
    api.getStatus.mockResolvedValue(status({ state: 'degraded', reason: 'unauthorized' }));
    api.getSettings.mockResolvedValue({
      url: 'https://host.docker.internal:8581',
      credentialConfigured: true,
      credentialUpdatedAt: null,
      caCertificate: null,
      updatedAt: null,
      source: 'deployment',
      deploymentTrust: 'derived',
      deploymentProblem: null,
    });
    renderMatter('/matter/infrastructure');
    await screen.findByTestId('matter-settings-deployment');
    expect(await screen.findByTestId('matter-hint')).toHaveTextContent(
      'Set the same MATTER_SIDECAR_AUTH_TOKEN for the sidecar and for Attraccess',
    );
  });

  it('shows the CA certificate from MATTER_SIDECAR_CA_FILE read-only', async () => {
    const ca = '-----BEGIN CERTIFICATE-----\nMIIBXzCCAQSgAwIBAgIU\n-----END CERTIFICATE-----';
    api.getSettings.mockResolvedValue({
      url: 'https://matter.lan:8581',
      credentialConfigured: true,
      credentialUpdatedAt: null,
      caCertificate: ca,
      updatedAt: null,
      source: 'deployment',
      deploymentTrust: 'ca_file',
      deploymentProblem: null,
    });
    renderMatter('/matter/infrastructure');
    const field = await screen.findByTestId('matter-ca-readonly');
    expect(field).toHaveValue(ca);
    expect(field).toHaveAttribute('readonly');
    expect(screen.getByText('Read from MATTER_SIDECAR_CA_FILE.')).toBeInTheDocument();
    expect(screen.getByTestId('matter-trust-deployment')).toHaveTextContent('MATTER_SIDECAR_CA_FILE');
  });

  it('labels the versions of an unavailable sidecar as last known', async () => {
    api.getStatus.mockResolvedValue(status({ state: 'degraded', reason: 'unavailable' }));
    renderMatter('/matter/infrastructure');
    expect(await screen.findByTestId('matter-sidecar-version')).toHaveTextContent('Sidecar (last known)');
    expect(screen.getByTestId('matter-matterjs-version')).toHaveTextContent('matter.js (last known)');
    expect(screen.getByTestId('matter-wire-version')).toHaveTextContent('Wire version (last known)');
  });

  it('labels the versions plainly while connected', async () => {
    renderMatter('/matter/infrastructure');
    expect(await screen.findByTestId('matter-sidecar-version')).not.toHaveTextContent('last known');
  });
});
