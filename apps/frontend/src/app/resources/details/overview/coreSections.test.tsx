import '@testing-library/jest-dom/vitest';
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import usePluginState from '../../../plugins/plugin.state';
import { FactsLine } from './components/FactsLine';
import { NeedsAttentionButton } from './components/NeedsAttentionButton';
import { StatusChip } from './components/StatusChip';
import { OverviewSectionsProvider } from './model/OverviewSectionsProvider';
import { ResourceOverviewTab } from './ResourceOverviewTab';

type Viewer = 'admin' | 'member' | 'newcomer' | 'maintainer' | 'introducer' | 'billing';

const state = vi.hoisted(() => ({
  viewer: 'admin' as string,
  phone: false,
  inSession: false,
  maintenanceRunning: false,
  documentation: '# Rules\n\n1. Goggles\n2. Fan on\n3. Stay\n',
  meters: [] as unknown[],
  flows: [] as unknown[],
  devices: [] as unknown[],
  reasons: [] as unknown[],
  requests: [] as unknown[],
  ratio: 1.1,
  upcomingInDays: 2,
  metering: {} as unknown,
  tracking: 'waiting',
  modules: ['billing', 'maintenance'],
  licenseQuery: undefined as object | undefined,
}));

vi.mock('../../../../hooks/useIsDesktop', () => ({ useMediaQuery: () => state.phone }));
vi.mock('../../../../hooks/useAuth', () => ({
  useAuth: () => ({
    user: { id: 1 },
    isAuthenticated: true,
    hasPermission: (permission: string) =>
      state.viewer === 'admin' || (state.viewer === 'billing' && permission === 'billing.manage'),
  }),
}));
vi.mock('../../../../components/toastProvider', () => ({
  useToastMessage: () => ({ success: vi.fn(), error: vi.fn() }),
}));
vi.mock('../../../../utils/live-updates', () => ({ useLiveUpdates: () => undefined }));
vi.mock('@tanstack/react-query', async (original) => ({
  ...(await original<typeof import('@tanstack/react-query')>()),
  useQueryClient: () => ({ invalidateQueries: vi.fn() }),
}));
vi.mock('../../usage/resourceUsageSession', () => ({ ResourceUsageSession: () => <div>Session controls</div> }));
vi.mock('./ResourceDocsPreviewCard', () => ({ ResourceDocsPreviewCard: () => <div>Docs body</div> }));
vi.mock('./sections/YouBody', () => ({ YouBody: () => <div>You body</div> }));
vi.mock('../../PeopleManagement/usePeopleRows', () => ({
  usePeopleRows: () => ({
    rows: [{ hasValidIntroduction: true }, { hasValidIntroduction: true }, { hasValidIntroduction: false }],
    isLoading: false,
  }),
}));
vi.mock('../../operatingDuration', () => ({
  useOperatingDuration: () => ({ data: { operatingDataAvailable: false, sessionDurationMs: 5_400_000 } }),
}));
vi.mock('../operating-readiness', () => ({ useOperatingTrackingReadinessFromSummary: () => state.tracking }));
vi.mock('../resourceBillingInfo/metering/useLiveSessionBill', () => ({
  useLiveSessionBill: () => ({
    meters: [{ id: 1, meterName: 'Energy', latestValue: '2' }],
    showsEstimate: true,
    estimateText: '4.20 €',
  }),
}));

const day = 24 * 60 * 60 * 1000;
const query = (data: unknown) => ({ data, isLoading: false, isError: false });

vi.mock('@attraccess/react-query-client', async (original) => ({
  ...(await original<typeof import('@attraccess/react-query-client')>()),
  useGetOneResourceById: () =>
    query({
      id: 5,
      name: 'Laser',
      type: 'machine',
      documentationType: state.documentation ? 'markdown' : null,
      documentationMarkdown: state.documentation,
      groups: [{ id: 1, name: 'Lasers' }],
    }),
  useResourceIntroducersIsIntroducer: () => query({ isIntroducer: state.viewer === 'introducer' }),
  useResourceIntroducersGetNames: () => query([{ userId: 2, username: 'Alex', role: 'introducer' }]),
  useCanManageMaintenance: () => query({ canManage: ['admin', 'maintainer'].includes(state.viewer) }),
  useResourceUsageCanControl: () => query({ canControl: ['member', 'maintainer'].includes(state.viewer) }),
  useGetLicenseInformation: () => state.licenseQuery ?? query({ valid: true, modules: state.modules }),
  useGetBillingConfiguration: () => query({ currency: '€', minorUnit: 2 }),
  useGetResourceBillingConfiguration: () =>
    query({ configuration: { creditsPerUsage: 100, creditsPerMinute: 25 }, additionalItems: [] }),
  useGetBillingBalance: () => query({ value: 4293 }),
  useListResourceMeters: () => query(state.meters),
  useListResourceFlows: () => query(state.flows),
  useGetResourceMeteringStatus: () => query(state.metering),
  useResourceUsageStartReadiness: () => query({ ready: state.reasons.length === 0, reasons: state.reasons }),
  useResourceUsageGetHistory: () => query({ total: 4, data: [{ startTime: '2026-05-01T10:00:00Z' }] }),
  useResourceUsageGetActiveSession: () =>
    query({
      usages: state.inSession ? [{ id: 9, userId: 1, startTime: new Date().toISOString() }] : [],
      maxParallelSessions: 1,
    }),
  useResourceDevicesGetAll: () => query({ devices: state.devices }),
  useGetResourceHealth: () => query({ unhealthyEntries: [{ id: 3, identifier: 'Chiller', reason: 'Too warm' }] }),
  useClearResourceHealthEntry: () => ({ mutate: vi.fn(), isPending: false }),
  useListMaintenanceRequests: () => query({ data: state.requests }),
  useFindMaintenances: () =>
    query({
      data: [
        { id: 2, startTime: new Date(Date.now() + state.upcomingInDays * day).toISOString(), endTime: null },
        ...(state.maintenanceRunning
          ? [{ id: 3, startTime: new Date(Date.now() - day).toISOString(), endTime: null }]
          : []),
      ],
    }),
  useFindMaintenanceSchedules: () =>
    query([{ id: 4, name: 'Lens cleaning', enabled: true, progress: { ratio: state.ratio } }]),
}));

function mount(viewer: Viewer) {
  state.viewer = viewer;
  return render(
    <MemoryRouter>
      <OverviewSectionsProvider resourceId={5}>
        <StatusChip resourceId={5} />
        <FactsLine />
        <NeedsAttentionButton />
        <ResourceOverviewTab />
      </OverviewSectionsProvider>
    </MemoryRouter>,
  );
}

const cy = (name: string) => document.querySelector<HTMLElement>(`[data-cy="${name}"]`);
const tiles = () =>
  [...document.querySelectorAll('[data-cy="resource-manager-region"] [data-cy^="resource-summary-"]')].map((tile) =>
    tile.getAttribute('data-cy')?.replace('resource-summary-', ''),
  );
const attention = () => [...document.querySelectorAll('[data-cy="resource-attention-item"]')];

beforeEach(() => {
  state.phone = false;
  state.inSession = false;
  state.maintenanceRunning = false;
  state.documentation = '# Rules\n\n1. Goggles\n2. Fan on\n3. Stay\n';
  state.meters = [{ id: 1, name: 'Energy', creditsPerUnit: 35, lifetimeValue: '12' }];
  state.flows = [];
  state.reasons = [];
  state.requests = [{ id: 1, reason: 'Lens is dirty' }];
  state.ratio = 1.1;
  state.upcomingInDays = 2;
  state.metering = { meters: [], unsettled: [] };
  state.tracking = 'waiting';
  state.modules = ['billing', 'maintenance'];
  state.licenseQuery = undefined;
  usePluginState.setState({ plugins: [] });
  if (!Element.prototype.getAnimations)
    Object.defineProperty(Element.prototype, 'getAnimations', { configurable: true, value: () => [] });
});
afterEach(cleanup);

describe('resource page per viewer', () => {
  it('has a Devices tile only when flows use devices and the viewer may edit them', () => {
    state.devices = [
      {
        ...{ provider: 'shelly', id: 's', name: 'Plug', missing: null },
        ...{ health: { state: 'reachable', reason: null, since: null }, attention: [], values: [], nodes: [] },
      },
    ];
    mount('admin');
    expect(tiles()).toContain('devices');
    expect(cy('resource-summary-devices')).toHaveTextContent('All reachable');
    cleanup();
    mount('maintainer');
    expect(tiles()).not.toContain('devices');
    state.devices = [];
  });

  it('gives an admin every tile, and every problem with a fix button', async () => {
    state.reasons = [{ code: 'METER_NOT_CONFIGURED', meterId: 1, meterName: 'Energy' }];
    mount('admin');

    expect(tiles()).toEqual(['meters', 'maintenance', 'prices', 'people', 'usage', 'settings']);
    expect(cy('resource-status-chip')).toHaveTextContent('Cannot start');
    expect(cy('resource-card-docs')).toBeInTheDocument();
    expect(cy('resource-card-you')).toBeInTheDocument();
    // Three on the card, the rest behind "show all".
    expect(attention()).toHaveLength(3);

    fireEvent.click(screen.getByRole('button', { name: /need attention/ }));
    const dialog = await screen.findByRole('dialog');
    const items = [...dialog.querySelectorAll('[data-cy="resource-attention-item"]')];
    // Blocking meter, unhealthy entry, due schedule, open request, tracking, upcoming maintenance.
    expect(items).toHaveLength(6);
    for (const item of items) expect(within(item as HTMLElement).getByRole('button')).toBeInTheDocument();
  });

  it('names each stopped flow to everyone who may edit the resource, with a link to its repair', () => {
    state.flows = [
      { id: 3, name: 'Main flow', stopped: { stoppedAt: '2026-12-01T00:00:00.000Z', problemCount: 2 } },
      { id: 4, name: 'Night', stopped: null },
    ];
    mount('admin');
    fireEvent.click(screen.getByRole('button', { name: /need attention/ }));
    expect(screen.getAllByText('Flow "Main flow" is stopped').length).toBeGreaterThan(0);
    expect(screen.queryByText('Flow "Night" is stopped')).toBeNull();
  });

  it.each(['missing', 'unavailable'])(
    'lists neither absent meters nor tracking that is %s: both are optional',
    (tracking) => {
      state.meters = [];
      state.tracking = tracking;
      state.requests = [];
      state.ratio = 0.5;
      state.upcomingInDays = 30;
      mount('admin');

      // Only the unhealthy entry is left.
      expect(attention()).toHaveLength(1);
      expect(attention()[0]).toHaveTextContent('Chiller');
      expect(cy('resource-summary-meters')).toHaveTextContent('No meters');
    },
  );

  it('counts only what refuses a start as blocking on a phone', () => {
    state.phone = true;
    state.reasons = [{ code: 'METER_NOT_CONFIGURED', meterId: 1, meterName: 'Energy' }];
    mount('admin');

    // The meter and the unhealthy entry block; the due schedule is danger, but does not.
    expect(cy('resource-attention-card')).toHaveTextContent('+5 more · 2 blocking');
  });

  it('gives a billing manager the prices tile with the metering problems, but no meters tile', () => {
    state.metering = {
      meters: [{ meterId: 1, name: 'Energy', problems: ['in-disabled-flow'], allocation: 'session' }],
      unsettled: [{ sessionId: 8, meterName: 'Energy', status: 'pending' }],
    };
    mount('billing');

    expect(tiles()).toEqual(['prices']);
    const titles = attention().map((item) => item.textContent);
    expect(titles.some((title) => title?.includes('Energy has nodes in a switched-off flow'))).toBe(true);
    expect(titles.some((title) => title?.includes('Energy: settlement pending'))).toBe(true);
    // Without flows access, the fix opens the Prices drawer and its notices.
    for (const item of attention()) {
      expect(within(item as HTMLElement).getByRole('button')).toHaveTextContent('Review');
    }
  });

  it.each([
    ['12', 'Energy 12'],
    [null, 'Energy'],
  ])('shows the first meter in the Meters tile, with its total only when it is visible (%s)', (lifetimeValue, hint) => {
    state.meters = [{ id: 1, name: 'Energy', creditsPerUnit: 0, lifetimeValue }];
    mount('admin');
    expect(cy('resource-summary-meters')).toHaveTextContent(hint);
    expect(cy('resource-summary-meters')?.textContent).not.toMatch(/null|NaN|Energy 0/);
  });

  it('reports a meter in a switched-off flow from the Meters tile when billing is off', () => {
    state.modules = ['maintenance'];
    state.meters = [{ id: 1, name: 'Energy', creditsPerUnit: 0, lifetimeValue: '12' }];
    state.metering = {
      meters: [{ meterId: 1, name: 'Energy', problems: ['in-disabled-flow'], allocation: 'session' }],
      unsettled: [],
    };
    mount('admin');

    expect(tiles()).not.toContain('prices');
    const switchedOff = attention().filter((item) =>
      item.textContent?.includes('Energy has nodes in a switched-off flow'),
    );
    expect(switchedOff).toHaveLength(1);
  });

  it('reports a meter in a switched-off flow once when billing is on', () => {
    // Few other items, so the card's top three include the meter's.
    state.requests = [];
    state.ratio = 0.5;
    state.upcomingInDays = 30;
    state.metering = {
      meters: [{ meterId: 1, name: 'Energy', problems: ['in-disabled-flow'], allocation: 'session' }],
      unsettled: [],
    };
    mount('admin');

    const switchedOff = attention().filter((item) =>
      item.textContent?.includes('Energy has nodes in a switched-off flow'),
    );
    expect(switchedOff).toHaveLength(1);
  });

  it('turns the maintenance tile amber from 85 % of a schedule, before anything is due', () => {
    state.requests = [];
    state.ratio = 0.85;
    mount('maintainer');

    const tile = cy('resource-summary-maintenance') as HTMLElement;
    expect(tile).toHaveTextContent('Lens cleaning due soon');
    // The only item is the planned service, a note that would leave the badge neutral.
    expect(within(tile).getByText('1').closest('.chip')).toHaveClass('chip--warning');
  });

  it('colours the maintenance value when there is no badge', () => {
    state.requests = [];
    state.ratio = 0.9;
    state.upcomingInDays = 10;
    mount('maintainer');

    const tile = cy('resource-summary-maintenance') as HTMLElement;
    expect(within(tile).getByText('Lens cleaning due soon')).toHaveClass('text-warning');
  });

  it('names price, next service and groups below the title', () => {
    mount('admin');

    const facts = cy('resource-facts') as HTMLElement;
    expect(facts).toHaveTextContent('1 €');
    expect(facts).toHaveTextContent('Energy');
    expect(facts).toHaveTextContent('Lasers');
    expect(facts.querySelectorAll('li')).toHaveLength(3);
  });

  it('gives a member in a session the cost so far and no manager region', () => {
    state.inSession = true;
    mount('member');

    expect(cy('resource-status-chip')).toHaveTextContent('In use by you');
    expect(cy('session-cost-summary')).toHaveTextContent('Energy: 2');
    expect(cy('session-cost-summary')).toHaveTextContent('4.20 €');
    expect(cy('resource-manager-region')).toBeNull();
    expect(screen.queryByRole('button', { name: /need attention/ })).toBeNull();
    expect(cy('resource-card-you')).toBeInTheDocument();
  });

  it('summarizes the docs and the balance on a phone', () => {
    state.phone = true;
    mount('member');

    expect(cy('resource-summary-docs')).toHaveTextContent('3 safety steps');
    expect(cy('resource-summary-you')).toHaveTextContent('42.93 €');
  });

  it('shows someone without an introduction neither "You" nor the region', () => {
    mount('newcomer');

    expect(cy('resource-card-you')).toBeNull();
    expect(cy('resource-manager-region')).toBeNull();
    expect(cy('resource-card-docs')).toBeInTheDocument();
  });

  it('gives a maintainer maintenance, health and usage', () => {
    state.maintenanceRunning = true;
    mount('maintainer');

    expect(tiles()).toEqual(['maintenance', 'usage']);
    expect(cy('resource-status-chip')).toHaveTextContent('Under maintenance');
    expect(attention().some((item) => item.textContent?.includes('Chiller'))).toBe(true);
  });

  it.each([
    ['an invalid license that lists both modules', { data: { valid: false, modules: ['billing', 'maintenance'] } }],
    [
      'a license that failed to load',
      { data: undefined, isPending: false, failureCount: 3, isFetchedAfterMount: true, fetchStatus: 'idle' },
    ],
  ])('gives an admin no maintenance and no prices tile for %s', (_name, licenseQuery) => {
    state.licenseQuery = licenseQuery;
    mount('admin');

    expect(tiles()).not.toContain('maintenance');
    expect(tiles()).not.toContain('prices');
    expect(tiles()).toContain('usage');
  });

  it('gives an introducer only people', () => {
    state.documentation = '';
    mount('introducer');

    expect(tiles()).toEqual(['people']);
    expect(attention()).toHaveLength(0);
    expect(cy('resource-card-docs')).toBeNull();
  });
});
