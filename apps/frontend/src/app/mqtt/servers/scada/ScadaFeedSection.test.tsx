// @vitest-environment happy-dom
import '@testing-library/jest-dom/vitest';
import { cleanup, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ScadaFeedSection } from './ScadaFeedSection';

const mocks = vi.hoisted(() => ({
  modules: ['scada'] as string[],
  update: vi.fn(),
  rebirth: vi.fn(),
  feedRequests: vi.fn(),
  toastError: vi.fn(),
  onUpdateError: undefined as ((error: Error) => void) | undefined,
  feed: {
    enabled: false,
    groupId: 'Attraccess',
    edgeNodeId: 'workshop',
    primaryHostId: null,
    categories: {
      resourceState: true,
      usageSessions: true,
      releaseDecisions: true,
      meters: true,
      maintenance: true,
      deviceHealth: true,
    },
    pluginCategories: {},
    personalData: 'off',
    plugins: [{ name: 'wago', hasPersonalMetrics: false }],
  },
  otherFeed: undefined as object | undefined,
  status: {
    state: 'connected',
    bdSeq: 4,
    lastBirthAt: null,
    publishedDevices: 12,
    messagesSent: 99,
    lastError: null,
  },
}));

vi.mock('@attraccess/react-query-client', () => ({
  ScadaPersonalData: { OFF: 'off', PSEUDONYM: 'pseudonym', NAME: 'name' },
  ScadaFeedState: {
    DISABLED: 'disabled',
    CONNECTED: 'connected',
    WAITING_FOR_HOST: 'waiting_for_host',
    DISCONNECTED: 'disconnected',
  },
  useGetLicenseInformation: () => ({ data: { modules: mocks.modules } }),
  useScadaFeedGet: ({ path }: { path: { serverId: number } }) => {
    mocks.feedRequests();
    // Server 8 has an edge node of its own; both are cached, so switching never unmounts the section.
    return { data: path.serverId === 8 ? mocks.otherFeed : mocks.feed, isError: false };
  },
  useScadaFeedGetKey: 'scada-feed',
  useScadaFeedStatus: () => ({ data: mocks.status, isError: false }),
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
  useToastMessage: () => ({ success: vi.fn(), error: mocks.toastError }),
}));

beforeEach(() => {
  vi.clearAllMocks();
  mocks.modules = ['scada'];
});
afterEach(cleanup);

describe('SCADA feed section', () => {
  it('shows a license hint and a disabled switch without the module, and asks the API nothing', () => {
    mocks.modules = ['attractap'];
    render(<ScadaFeedSection mqttServerId={7} />);

    expect(screen.getByText(/does not include the SCADA module/)).toBeInTheDocument();
    expect(screen.getByRole('switch', { name: 'Publish the SCADA feed' })).toBeDisabled();
    expect(mocks.feedRequests).not.toHaveBeenCalled();
    expect(screen.queryByRole('button', { name: 'Save SCADA feed' })).not.toBeInTheDocument();
  });

  it('saves the chosen settings, with plugin categories and without a primary host', async () => {
    render(<ScadaFeedSection mqttServerId={7} />);

    await userEvent.click(screen.getByRole('switch', { name: 'Publish the SCADA feed' }));
    await userEvent.click(screen.getByRole('checkbox', { name: 'Maintenance' }));
    await userEvent.click(screen.getByRole('checkbox', { name: 'Plugin: wago' }));
    await userEvent.click(screen.getByRole('button', { name: 'Save SCADA feed' }));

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
      },
    });
  });

  it("shows the other server's settings when the page switches servers in place", () => {
    mocks.otherFeed = { ...mocks.feed, edgeNodeId: 'second-hall' };
    const { rerender } = render(<ScadaFeedSection mqttServerId={7} />);
    expect(screen.getByRole('textbox', { name: 'Edge node ID' })).toHaveValue('workshop');

    rerender(<ScadaFeedSection mqttServerId={8} />);

    expect(screen.getByRole('textbox', { name: 'Edge node ID' })).toHaveValue('second-hall');
  });

  it('refuses an id with MQTT wildcard characters', async () => {
    render(<ScadaFeedSection mqttServerId={7} />);

    await userEvent.type(screen.getByRole('textbox', { name: 'Group ID' }), '/#');

    expect(screen.getByText('Use 1 to 64 characters without +, / or #, and not only spaces.')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Save SCADA feed' })).toBeDisabled();
  });

  it("reports a refused save with the server's message, not the HTTP status text", () => {
    render(<ScadaFeedSection mqttServerId={7} />);

    mocks.onUpdateError?.(
      Object.assign(new Error('Bad Request'), { body: { message: 'The database is not reachable' } }),
    );

    expect(mocks.toastError).toHaveBeenCalledWith({
      title: 'The SCADA feed could not be saved',
      description: 'The database is not reachable',
    });
  });

  it('shows the feed status and sends a rebirth', async () => {
    render(<ScadaFeedSection mqttServerId={7} />);

    expect(screen.getByText('Connected')).toBeInTheDocument();
    expect(screen.getByText('99')).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Send rebirth now' }));

    expect(mocks.rebirth).toHaveBeenCalledWith({ path: { serverId: 7 } });
  });
});
