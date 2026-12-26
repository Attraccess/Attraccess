// @vitest-environment happy-dom
import '@testing-library/jest-dom/vitest';
import { act, cleanup, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { useReducer } from 'react';
import { createMemoryRouter, RouterProvider, useParams } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ScadaFeedSection } from './ScadaFeedSection';
vi.mock('../../../../hooks/useAuth', () => ({ useAuth: () => ({ isAuthenticated: true }) }));

const baseFeed = () => ({
  enabled: false,
  groupId: 'Attraccess',
  edgeNodeId: 'workshop',
  primaryHostId: null as string | null,
  categories: {
    resourceState: true,
    usageSessions: true,
    releaseDecisions: true,
    meters: true,
    maintenance: true,
    deviceHealth: true,
  },
  pluginCategories: {} as Record<string, boolean>,
  personalData: 'off',
  publishValuesAfterBirth: true,
  plugins: [{ name: 'wago', hasPersonalMetrics: false }],
});

const baseStatus = () => ({
  state: 'connected',
  bdSeq: 4,
  lastBirthAt: null,
  publishedDevices: 12,
  messagesSent: 99,
  lastError: null as string | null,
});

const mocks = vi.hoisted(() => ({
  modules: ['scada'] as string[],
  valid: true,
  failed: false,
  loading: false,
  feedError: false,
  refresh: () => undefined as void,
  update: vi.fn(),
  rebirth: vi.fn(),
  feedRequests: vi.fn(),
  toastError: vi.fn(),
  onUpdateError: undefined as ((error: Error) => void) | undefined,
  feed: undefined as unknown as ReturnType<typeof baseFeed>,
  otherFeed: undefined as object | undefined,
  status: undefined as unknown as ReturnType<typeof baseStatus>,
}));

vi.mock('@attraccess/react-query-client', () => ({
  ScadaPersonalData: { OFF: 'off', PSEUDONYM: 'pseudonym', NAME: 'name' },
  ScadaFeedState: {
    DISABLED: 'disabled',
    CONNECTED: 'connected',
    WAITING_FOR_HOST: 'waiting_for_host',
    DISCONNECTED: 'disconnected',
  },
  useGetLicenseInformation: () =>
    mocks.loading
      ? { data: undefined, isPending: true, failureCount: 0, isFetchedAfterMount: false, fetchStatus: 'fetching' }
      : mocks.failed
        ? { data: undefined, isPending: false, failureCount: 3, isFetchedAfterMount: true, fetchStatus: 'idle' }
        : { data: { valid: mocks.valid, modules: mocks.modules } },
  useScadaFeedGet: ({ path }: { path: { serverId: number } }) => {
    mocks.feedRequests();
    const [, refresh] = useReducer((count: number) => count + 1, 0);
    mocks.refresh = refresh;
    // Server 8 has an edge node of its own; both are cached, so switching never unmounts the section.
    return { data: path.serverId === 8 ? mocks.otherFeed : mocks.feed, isError: mocks.feedError, refetch: vi.fn() };
  },
  useScadaFeedGetKey: 'scada-feed',
  useScadaFeedStatus: () => ({ data: mocks.status, isError: false, refetch: vi.fn() }),
  useScadaFeedStatusKey: 'scada-feed-status',
  useScadaFeedUpdate: (_client: unknown, options: { onError: (error: Error) => void }) => {
    mocks.onUpdateError = options.onError;
    return { mutate: mocks.update, isPending: false };
  },
  useScadaFeedRegeneratePseudonymSecret: () => ({ mutateAsync: vi.fn(), isPending: false }),
  useScadaFeedRebirth: () => ({ mutate: mocks.rebirth, isPending: false }),
}));
vi.mock('@tanstack/react-query', () => ({ useQueryClient: () => ({ invalidateQueries: vi.fn() }) }));
vi.mock('../../../../components/toastProvider', () => ({
  useToastMessage: () => ({ success: vi.fn(), error: mocks.toastError, licenseRefusal: () => false }),
}));

function ServerPage() {
  const { serverId } = useParams();
  return <ScadaFeedSection mqttServerId={Number(serverId)} />;
}

/** The section on the server page, as the router shows it. */
function show(serverId = 7) {
  const router = createMemoryRouter(
    [
      { path: '/devices/mqtt/servers/:serverId', element: <ServerPage /> },
      { path: '/devices/mqtt/servers', element: <p>Server list</p> },
    ],
    { initialEntries: [`/devices/mqtt/servers/${serverId}`] },
  );
  render(<RouterProvider router={router} />);
  return router;
}

const textbox = (name: string) => screen.getByRole('textbox', { name: new RegExp(`^${name}`) });
const save = () => screen.getByRole('button', { name: 'Save SCADA feed' });
const regenerate = () => screen.queryByRole('button', { name: 'Regenerate pseudonyms' });

beforeEach(() => {
  vi.clearAllMocks();
  mocks.modules = ['scada'];
  mocks.valid = true;
  mocks.failed = false;
  mocks.loading = false;
  mocks.feedError = false;
  mocks.feed = baseFeed();
  mocks.status = baseStatus();
});
afterEach(cleanup);

describe('SCADA feed section', () => {
  it('shows a license hint and a disabled switch without the module, and asks the API nothing', () => {
    mocks.modules = ['attractap'];
    show();

    expect(screen.getByText("The SCADA feed is not included in this instance's license.")).toBeInTheDocument();
    expect(screen.getByRole('switch', { name: 'Publish the SCADA feed' })).toBeDisabled();
    expect(mocks.feedRequests).not.toHaveBeenCalled();
    expect(screen.queryByRole('button', { name: 'Save SCADA feed' })).not.toBeInTheDocument();
  });

  it('renders nothing and asks the API nothing while the license loads', () => {
    mocks.loading = true;
    show();

    expect(document.querySelector('[data-cy="scada-feed-section"]')).toBeNull();
    expect(document.querySelector('[data-cy="scada-feed-not-licensed"]')).toBeNull();
    expect(mocks.feedRequests).not.toHaveBeenCalled();
  });

  it.each([
    ['an invalid key that lists the module', () => (mocks.valid = false)],
    ['a license that failed to load', () => (mocks.failed = true)],
  ])('shows the not-licensed state for %s', (_name, arrange) => {
    arrange();
    show();

    expect(document.querySelector('[data-cy="scada-feed-not-licensed"]')).toBeInTheDocument();
    expect(mocks.feedRequests).not.toHaveBeenCalled();
  });

  it('says that the feed saves apart from the server form', () => {
    show();

    expect(screen.getByText('Saved separately from the server settings above.')).toBeInTheDocument();
  });

  it('saves the chosen settings, with plugin categories and without a primary host', async () => {
    show();

    await userEvent.click(screen.getByRole('switch', { name: 'Publish the SCADA feed' }));
    await userEvent.click(screen.getByRole('checkbox', { name: /^Maintenance/ }));
    await userEvent.click(screen.getByRole('checkbox', { name: /^Plugin: wago/ }));
    await userEvent.click(save());

    expect(mocks.update).toHaveBeenCalledWith({
      path: { serverId: 7 },
      body: {
        enabled: true,
        groupId: 'Attraccess',
        edgeNodeId: 'workshop',
        primaryHostId: null,
        categories: { ...mocks.feed.categories, maintenance: false },
        pluginCategories: { wago: false },
        personalData: 'off',
        publishValuesAfterBirth: true,
      },
    });
  });

  it('shows a plugin with personal metrics off and stores no choice for it until the admin switches it', async () => {
    mocks.feed.plugins = [
      { name: 'badges', hasPersonalMetrics: true },
      { name: 'wago', hasPersonalMetrics: false },
    ];
    show();

    expect(screen.getByRole('checkbox', { name: /^Plugin: badges/ })).not.toBeChecked();
    expect(screen.getByRole('checkbox', { name: /^Plugin: wago/ })).toBeChecked();

    await userEvent.click(screen.getByRole('checkbox', { name: /^Maintenance/ }));
    await userEvent.click(save());
    expect(mocks.update.mock.lastCall?.[0].body.pluginCategories).toEqual({});

    await userEvent.click(screen.getByRole('checkbox', { name: /^Plugin: badges/ }));
    await userEvent.click(save());
    expect(mocks.update.mock.lastCall?.[0].body.pluginCategories).toEqual({ badges: true });
  });

  it("shows the other server's settings when the page switches servers in place", async () => {
    mocks.otherFeed = { ...mocks.feed, edgeNodeId: 'second-hall' };
    const router = show(7);
    expect(textbox('Edge node ID')).toHaveValue('workshop');

    await act(() => router.navigate('/devices/mqtt/servers/8'));

    expect(textbox('Edge node ID')).toHaveValue('second-hall');
  });

  it('marks the group and edge node id as required, the primary host id not', () => {
    show();

    expect(textbox('Group ID')).toBeRequired();
    expect(textbox('Edge node ID')).toBeRequired();
    expect(textbox('Primary host ID')).not.toBeRequired();
  });

  it.each([
    ['Group ID', '/#'],
    ['Edge node ID', '+'],
    ['Edge node ID', 'x'.repeat(65)],
    ['Primary host ID', '+'],
    ['Primary host ID', 'x'.repeat(65)],
  ])('refuses %s %j', async (field, value) => {
    show();

    await userEvent.clear(textbox(field));
    await userEvent.type(textbox(field), value);

    expect(screen.getByText('Use 1 to 64 characters without +, / or #, and not only spaces.')).toBeInTheDocument();
    expect(save()).toBeDisabled();
  });

  it('accepts an id of exactly 64 characters', async () => {
    show();

    await userEvent.clear(textbox('Edge node ID'));
    await userEvent.type(textbox('Edge node ID'), 'x'.repeat(64));

    expect(save()).toBeEnabled();
  });

  it('offers to regenerate pseudonyms only while the saved setting publishes them', async () => {
    show();
    expect(regenerate()).not.toBeInTheDocument();
    cleanup();

    mocks.feed.personalData = 'pseudonym';
    show();
    expect(regenerate()).toBeInTheDocument();
  });

  it('does not offer to regenerate pseudonyms for a choice that is not saved yet', async () => {
    show();

    await userEvent.click(screen.getByRole('button', { name: /Personal data/ }));
    await userEvent.click(await screen.findByRole('option', { name: /^Pseudonym/ }));

    expect(screen.getByRole('button', { name: /Personal data/ })).toHaveTextContent('Pseudonym');
    expect(regenerate()).not.toBeInTheDocument();
  });

  it('asks before leaving the page with unsaved feed changes', async () => {
    const router = show();

    await userEvent.click(screen.getByRole('switch', { name: 'Publish the SCADA feed' }));
    await act(() => router.navigate('/devices/mqtt/servers'));

    expect(await screen.findByText('Discard SCADA feed changes?')).toBeInTheDocument();
    expect(router.state.location.pathname).toBe('/devices/mqtt/servers/7');
  });

  it('forgets a plugin switch that is switched back, and leaves without asking', async () => {
    mocks.feed.plugins = [{ name: 'badges', hasPersonalMetrics: true }];
    const router = show();

    const badges = () => screen.getByRole('checkbox', { name: /^Plugin: badges/ });
    await userEvent.click(badges());
    await userEvent.click(badges());
    await act(() => router.navigate('/devices/mqtt/servers'));

    expect(router.state.location.pathname).toBe('/devices/mqtt/servers');
  });

  it('shows the stored values-after-births choice and saves a change of it', async () => {
    mocks.feed.publishValuesAfterBirth = false;
    show();

    const values = screen.getByRole('checkbox', { name: /^Send current values after births/ });
    expect(values).not.toBeChecked();
    expect(screen.getByText(/WAGO VC Hub that take no values from births/)).toBeInTheDocument();
    await userEvent.click(values);
    expect(values).toBeChecked();
    await userEvent.click(save());

    expect(mocks.update.mock.lastCall?.[0].body.publishValuesAfterBirth).toBe(true);
  });

  it('has values after births on by default', () => {
    delete (mocks.feed as { publishValuesAfterBirth?: boolean }).publishValuesAfterBirth;
    show();

    expect(screen.getByRole('checkbox', { name: /^Send current values after births/ })).toBeChecked();
  });

  it('asks before leaving the page with an unsaved values-after-births change', async () => {
    const router = show();

    await userEvent.click(screen.getByRole('checkbox', { name: /^Send current values after births/ }));
    await act(() => router.navigate('/devices/mqtt/servers'));

    expect(await screen.findByText('Discard SCADA feed changes?')).toBeInTheDocument();
  });

  it('leaves without asking when nothing changed', async () => {
    const router = show();

    await act(() => router.navigate('/devices/mqtt/servers'));

    expect(router.state.location.pathname).toBe('/devices/mqtt/servers');
  });

  it("reports a refused save with the server's message, not the HTTP status text", () => {
    show();

    mocks.onUpdateError?.(
      Object.assign(new Error('Bad Request'), { body: { message: 'The database is not reachable' } }),
    );

    expect(mocks.toastError).toHaveBeenCalledWith({
      title: 'The SCADA feed could not be saved',
      description: 'The database is not reachable',
    });
  });

  it('keeps the draft and its unsaved-changes guard when a refresh fails', async () => {
    const router = show();
    await userEvent.type(textbox('Group ID'), '-typed');
    mocks.feedError = true;
    act(() => mocks.refresh());

    expect(document.querySelector('[data-cy="scada-feed-load-error"]')).toBeNull();
    expect(textbox('Group ID')).toHaveValue('Attraccess-typed');
    await act(() => router.navigate('/devices/mqtt/servers'));
    expect(screen.queryByText('Server list')).toBeNull();
    expect(screen.getByRole('alertdialog')).toBeInTheDocument();
  });

  it('shows the load error when the feed was never loaded', () => {
    mocks.feed = undefined as never;
    mocks.feedError = true;
    show();
    expect(document.querySelector('[data-cy="scada-feed-load-error"]')).toBeInTheDocument();
  });

  it('shows the feed status and sends a rebirth', async () => {
    show();

    expect(screen.getByText('Connected')).toBeInTheDocument();
    expect(screen.getByText('99')).toBeInTheDocument();
    expect(screen.queryByText('Available while the feed is connected.')).not.toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Send rebirth now' }));

    expect(mocks.rebirth).toHaveBeenCalledWith({ path: { serverId: 7 } });
  });

  it('explains why a rebirth is not possible while the feed is not connected', () => {
    mocks.status = { ...baseStatus(), state: 'disconnected' };
    show();

    expect(screen.getByRole('button', { name: 'Send rebirth now' })).toBeDisabled();
    expect(screen.getByText('Available while the feed is connected.')).toBeInTheDocument();
  });

  it('shows only the state and a hint while the feed is disabled', () => {
    mocks.status = { ...baseStatus(), state: 'disabled', bdSeq: null, publishedDevices: 0, messagesSent: 0 };
    show();

    expect(screen.getByText('Disabled')).toBeInTheDocument();
    expect(screen.getByText('Switch on and save the feed to see its status.')).toBeInTheDocument();
    expect(screen.queryByText('Connection counter (bdSeq)')).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Send rebirth now' })).not.toBeInTheDocument();
  });
});
