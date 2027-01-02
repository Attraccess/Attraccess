import '@testing-library/jest-dom/vitest';
import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ResourceUsageSession } from './index';
import { createMockResource } from '../../../../../test-utils/fixtures';
import { SupervisionMode } from '@attraccess/react-query-client';

const {
  canControl,
  hasPermission,
  activeSession,
  parallel,
  liveUpdate,
  invalidateQueries,
  loading,
  maintenances,
  clock,
  license,
} = vi.hoisted(() => ({
  license: { status: 'licensed' },
  canControl: { value: true },
  hasPermission: { value: false },
  activeSession: { value: null as { id: number; userId: number; startTime: string } | null },
  parallel: { value: null as Record<string, unknown> | null },
  liveUpdate: { onUpdate: undefined as undefined | ((data: Record<string, unknown>) => void) },
  invalidateQueries: vi.fn(),
  loading: { activeSession: false, canControl: false, introducers: false, maintenances: false },
  maintenances: {
    value: [] as Array<Record<string, unknown>>,
    query: undefined as unknown,
    enabled: undefined as boolean | undefined,
  },
  clock: { now: new Date('2030-06-01T12:00:00Z') },
}));

vi.mock('../../../../../components/licenseRefusal/useModuleLicense', () => ({
  useModuleLicense: () => ({ status: license.status, refusal: null }),
}));

vi.mock('../../../../../hooks/useAuth', () => ({
  useAuth: () => ({ user: { id: 1, username: 'me' }, hasPermission: () => hasPermission.value }),
}));

vi.mock('@attraccess/plugins-frontend-ui', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@attraccess/plugins-frontend-ui')>()),
  ...(await (() => ({
    useTranslations: () => ({ t: (key: string) => key, tExists: () => true }),
  }))()),
}));

vi.mock('../../../../../utils/live-updates', () => ({
  useLiveUpdates: ({ onUpdate }: { onUpdate: (data: Record<string, unknown>) => void }) => {
    liveUpdate.onUpdate = onUpdate;
  },
}));

// The child components are irrelevant here — we only assert which branch renders.
vi.mock('../StartSessionControls', () => ({
  StartSessionControls: ({ requiresSupervision }: { requiresSupervision?: boolean }) => (
    <div data-testid="start-controls" data-requires-supervision={String(!!requiresSupervision)} />
  ),
}));
vi.mock('../IntroductionRequiredDisplay', () => ({
  IntroductionRequiredDisplay: () => <div data-testid="introduction-required" />,
}));
vi.mock('../ActiveSessionDisplay', () => ({
  ActiveSessionDisplay: ({ usageId }: { usageId: number }) => (
    <div data-testid="active-session" data-usage-id={usageId} />
  ),
}));
vi.mock('../ParallelSessionsDisplay', () => ({
  ParallelSessionsDisplay: ({ usages, activeSessionCount, maxParallelSessions }: Record<string, unknown>) => (
    <div
      data-testid="parallel-sessions"
      data-others={(usages as unknown[]).length}
      data-count={String(activeSessionCount)}
      data-max={String(maxParallelSessions)}
    />
  ),
}));
vi.mock('../OtherUserSessionDisplay', () => ({
  OtherUserSessionDisplay: () => <div data-testid="other-user-session" />,
}));
vi.mock('../RetrainingStatusBanner', () => ({ RetrainingStatusBanner: () => null }));
vi.mock('./maintenance', () => ({ MaintenanceInProgressDisplay: () => <div data-testid="maintenance-in-progress" /> }));
vi.mock('../../../../../hooks/useMaintenanceNow', () => ({ useMaintenanceNow: () => clock.now }));
vi.mock('../../../details/maintenance-management/request', () => ({ RequestMaintenanceButton: () => null }));
vi.mock('../../../details/maintenance-management/instant', () => ({ InstantMaintenanceButton: () => null }));

vi.mock('@attraccess/react-query-client', async () => ({
  SupervisionMode: {
    INTRODUCTION_REQUIRED: 'introduction_required',
    SUPERVISION_ALLOWED: 'supervision_allowed',
    SUPERVISION_REQUIRED: 'supervision_required',
  },
  ResourceType: { MACHINE: 'machine', DOOR: 'door' },
  useResourceUsageCanControl: () => ({
    data: { canControl: canControl.value },
    isLoading: loading.canControl,
  }),
  UseResourceUsageCanControlKeyFn: ({ path: { resourceId } }: { path: { resourceId: number } }) => [
    'canControl',
    { resourceId },
  ],
  UseResourceUsageStartBlockedKeyFn: ({ path: { resourceId } }: { path: { resourceId: number } }) => [
    'startBlocked',
    { resourceId },
  ],
  UseGetAllResourcesKeyFn: (params: unknown) => ['allResources', params],
  UseGetButtonsKeyFn: ({ path: { resourceId } }: { path: { resourceId: number } }) => ['buttons', { resourceId }],
  useResourceIntroducersGetNames: () => ({ data: [], isLoading: loading.introducers }),
  useResourceUsageGetActiveSession: () => ({
    data: parallel.value ?? { usage: activeSession.value },
    isLoading: loading.activeSession,
  }),
  UseResourceUsageGetActiveSessionKeyFn: ({ path: { resourceId } }: { path: { resourceId: number } }) => [
    'activeSession',
    { resourceId },
  ],
  useFindMaintenances: (options: { query: unknown }, _key: unknown, queryOptions?: { enabled?: boolean }) => {
    maintenances.query = options.query;
    maintenances.enabled = queryOptions?.enabled;
    return { data: { data: maintenances.value }, isLoading: loading.maintenances };
  },
  UseResourceUsageGetHistoryKeyFn: (params: unknown) => ['history', params],
  useGetProjectUsageHistoryKey: 'projectHistory',
  useGetProjectUsageStatsKey: 'projectStats',
  useResourceUsageGetSessionKey: 'singleSession',
}));

vi.mock('@tanstack/react-query', () => ({
  useQueryClient: () => ({ invalidateQueries }),
}));

function renderSession(supervisionMode: SupervisionMode) {
  const resource = createMockResource({ id: 7, supervisionMode });
  return render(<ResourceUsageSession resourceId={7} resource={resource} />);
}

// This component decides *routing* only: introduction gate vs. start controls, and whether the user
// can start solo. Whether supervision_required forces a supervisor is decided inside
// StartSessionControls (see its own test) so that every call site inherits it — ATT-815.
describe('ResourceUsageSession routing', () => {
  beforeEach(() => {
    canControl.value = true;
    hasPermission.value = false;
    loading.activeSession = false;
    loading.canControl = false;
    loading.introducers = false;
    loading.maintenances = false;
    activeSession.value = null;
    parallel.value = null;
    invalidateQueries.mockClear();
    maintenances.value = [];
    clock.now = new Date('2030-06-01T12:00:00Z');
  });

  it('keeps the start controls for an upcoming maintenance and swaps them for the notice once it starts', () => {
    maintenances.value = [{ id: 1, startTime: '2030-06-01T12:00:30Z', endTime: null, completedAt: null }];
    const { rerender } = renderSession(SupervisionMode.SUPERVISION_ALLOWED);
    expect(screen.getByTestId('start-controls')).toBeInTheDocument();
    expect(screen.queryByTestId('maintenance-in-progress')).not.toBeInTheDocument();
    // Upcoming ones are read too, so the flip needs no refetch.
    expect(maintenances.query).toEqual({ includeActive: true, includeUpcoming: true, includePast: false });

    clock.now = new Date('2030-06-01T12:00:30Z');
    rerender(<ResourceUsageSession resourceId={7} resource={createMockResource({ id: 7 })} />);

    expect(screen.getByTestId('maintenance-in-progress')).toBeInTheDocument();
    expect(screen.queryByTestId('start-controls')).not.toBeInTheDocument();
  });

  it('shows the maintenance notice while an unfinished maintenance is past its expected end', () => {
    maintenances.value = [
      { id: 1, startTime: '2030-05-01T00:00:00Z', endTime: '2030-05-02T00:00:00Z', completedAt: null },
    ];
    renderSession(SupervisionMode.SUPERVISION_ALLOWED);

    expect(screen.getByTestId('maintenance-in-progress')).toBeInTheDocument();
  });

  it('shows no start controls while the maintenance read is pending', () => {
    loading.maintenances = true;
    renderSession(SupervisionMode.SUPERVISION_ALLOWED);

    expect(screen.queryByTestId('start-controls')).not.toBeInTheDocument();
  });

  it('lets an introduced user start solo on supervision_allowed', () => {
    renderSession(SupervisionMode.SUPERVISION_ALLOWED);

    expect(screen.getByTestId('start-controls')).toHaveAttribute('data-requires-supervision', 'false');
  });

  it('requires supervision on supervision_allowed when the user is not introduced', () => {
    canControl.value = false;

    renderSession(SupervisionMode.SUPERVISION_ALLOWED);

    expect(screen.getByTestId('start-controls')).toHaveAttribute('data-requires-supervision', 'true');
  });

  it('shows the introduction gate alongside start controls on supervision_required', () => {
    canControl.value = false;

    renderSession(SupervisionMode.SUPERVISION_REQUIRED);

    expect(screen.getByTestId('start-controls')).toBeInTheDocument();
    expect(screen.getByTestId('introduction-required')).toBeInTheDocument();
  });

  it('asks only the start-blocked query of this resource again when a plugin reports that its answer changed', () => {
    renderSession(SupervisionMode.SUPERVISION_ALLOWED);

    liveUpdate.onUpdate?.({ eventType: 'resource.start_blocked_changed', inUse: false });

    expect(invalidateQueries).toHaveBeenCalledOnce();
    expect(invalidateQueries).toHaveBeenCalledWith({ queryKey: ['startBlocked', { resourceId: 7 }] });
  });

  it('reads only the flow buttons of this resource again when its flows changed', () => {
    renderSession(SupervisionMode.SUPERVISION_ALLOWED);

    liveUpdate.onUpdate?.({ eventType: 'resource.flow.changed', inUse: true });

    expect(invalidateQueries).toHaveBeenCalledOnce();
    expect(invalidateQueries).toHaveBeenCalledWith({ queryKey: ['buttons', { resourceId: 7 }] });
  });

  it('still shows the introduction gate on introduction_required', () => {
    canControl.value = false;

    renderSession(SupervisionMode.INTRODUCTION_REQUIRED);

    expect(screen.getByTestId('introduction-required')).toBeInTheDocument();
  });

  it.each(['canControl', 'introducers'] as const)(
    'waits for the access decision while %s is loading before showing the introduction gate',
    (loadingState) => {
      canControl.value = false;
      loading[loadingState] = true;

      renderSession(SupervisionMode.INTRODUCTION_REQUIRED);

      expect(document.querySelector('[data-slot="spinner"]')).toBeInTheDocument();
      expect(screen.queryByTestId('introduction-required')).not.toBeInTheDocument();
    },
  );

  it("shows the introduction gate alongside another user's active session when supervision is allowed", () => {
    canControl.value = false;
    activeSession.value = { id: 8, userId: 2, startTime: '2026-08-20T10:00:00.000Z' };

    renderSession(SupervisionMode.SUPERVISION_ALLOWED);

    expect(screen.getByTestId('other-user-session')).toBeInTheDocument();
    expect(screen.getByTestId('introduction-required')).toBeInTheDocument();
  });

  it('shows the introduction gate alongside the current user’s active session', () => {
    canControl.value = false;
    activeSession.value = { id: 8, userId: 1, startTime: '2026-08-20T10:00:00.000Z' };

    renderSession(SupervisionMode.SUPERVISION_ALLOWED);

    expect(screen.getByTestId('introduction-required')).toBeInTheDocument();
    expect(screen.getByTestId('active-session')).toHaveAttribute('data-usage-id', '8');
  });

  describe('with parallel sessions', () => {
    const mine = { id: 8, userId: 1, startTime: '2026-08-20T10:00:00.000Z' };
    const other = { id: 9, userId: 2, startTime: '2026-08-20T11:00:00.000Z' };
    const response = (usages: unknown[], max = 3) => ({
      usage: usages[0] ?? null,
      usages,
      activeSessionCount: usages.length,
      maxParallelSessions: max,
      isFull: usages.length >= max,
    });

    it('shows my session and the others and hides the start controls when I already have a session', () => {
      parallel.value = response([other, mine]);

      renderSession(SupervisionMode.INTRODUCTION_REQUIRED);

      expect(screen.getByTestId('active-session')).toHaveAttribute('data-usage-id', '8');
      expect(screen.getByTestId('parallel-sessions')).toHaveAttribute('data-others', '1');
      expect(screen.queryByTestId('start-controls')).not.toBeInTheDocument();
    });

    it('keeps the start controls while slots are free and I have no session', () => {
      parallel.value = response([other]);

      renderSession(SupervisionMode.INTRODUCTION_REQUIRED);

      expect(screen.getByTestId('parallel-sessions')).toHaveAttribute('data-count', '1');
      expect(screen.getByTestId('start-controls')).toBeInTheDocument();
      expect(screen.queryByTestId('other-user-session')).not.toBeInTheDocument();
    });

    it('shows the full state without start controls', () => {
      parallel.value = response([other, { ...other, id: 10, userId: 3 }], 2);

      renderSession(SupervisionMode.INTRODUCTION_REQUIRED);

      expect(screen.getByTestId('parallel-sessions')).toHaveAttribute('data-max', '2');
      expect(screen.queryByTestId('start-controls')).not.toBeInTheDocument();
    });

    it('refetches the sessions when the live update reports a session event', () => {
      parallel.value = response([other]);
      renderSession(SupervisionMode.INTRODUCTION_REQUIRED);

      liveUpdate.onUpdate?.({ eventType: 'resource.usage.session_ended', inUse: true, activeSessionCount: 1 });
      expect(invalidateQueries).toHaveBeenCalledTimes(4);
      expect(invalidateQueries).toHaveBeenCalledWith({ queryKey: ['startBlocked', { resourceId: 7 }] });
      // Only this resource's queries: the dashboard shows many resources at once.
      expect(invalidateQueries).toHaveBeenCalledWith({ queryKey: ['activeSession', { resourceId: 7 }] });
      expect(invalidateQueries).toHaveBeenCalledWith({ queryKey: ['canControl', { resourceId: 7 }] });
      // The dashboard's "My sessions" list, by its exact key.
      expect(invalidateQueries).toHaveBeenCalledWith({
        queryKey: ['allResources', { query: { onlyInUseByMe: true, limit: 50, page: 1 } }],
        exact: true,
      });

      invalidateQueries.mockClear();
      liveUpdate.onUpdate?.({ eventType: 'resource.health_changed', activeSessionCount: 1 });
      expect(invalidateQueries).not.toHaveBeenCalled();
    });

    it('also refetches the history and what the projects were charged when a session switched its project', () => {
      parallel.value = response([other]);
      renderSession(SupervisionMode.INTRODUCTION_REQUIRED);

      liveUpdate.onUpdate?.({ eventType: 'resource.usage.project_switched', inUse: true, activeSessionCount: 1 });

      for (const key of ['history', 'singleSession', 'projectHistory', 'projectStats']) {
        expect(invalidateQueries).toHaveBeenCalledWith({ queryKey: [key] });
      }
      expect(invalidateQueries).toHaveBeenCalledWith({ queryKey: ['canControl', { resourceId: 7 }] });
    });

    it('refetches only the session and "My sessions" when a session was extended', () => {
      parallel.value = response([other]);
      renderSession(SupervisionMode.INTRODUCTION_REQUIRED);

      liveUpdate.onUpdate?.({ eventType: 'resource.usage.session_extended', inUse: true, activeSessionCount: 1 });
      // Who may start or control the machine stays the same, so those queries are not asked again.
      expect(invalidateQueries).toHaveBeenCalledTimes(2);
      expect(invalidateQueries).toHaveBeenCalledWith({ queryKey: ['activeSession', { resourceId: 7 }] });
      expect(invalidateQueries).toHaveBeenCalledWith({
        queryKey: ['allResources', { query: { onlyInUseByMe: true, limit: 50, page: 1 } }],
        exact: true,
      });
    });

    it('keeps the single-user display at limit 1', () => {
      parallel.value = response([other], 1);

      renderSession(SupervisionMode.INTRODUCTION_REQUIRED);

      expect(screen.getByTestId('other-user-session')).toBeInTheDocument();
      expect(screen.queryByTestId('parallel-sessions')).not.toBeInTheDocument();
    });

    it('lists every session when the limit was lowered to 1 while several still run', () => {
      parallel.value = response([other, { ...other, id: 10, userId: 3 }], 1);

      renderSession(SupervisionMode.INTRODUCTION_REQUIRED);

      expect(screen.getByTestId('parallel-sessions')).toHaveAttribute('data-others', '2');
      expect(screen.getByTestId('parallel-sessions')).toHaveAttribute('data-count', '2');
      expect(screen.queryByTestId('other-user-session')).not.toBeInTheDocument();
      expect(screen.queryByTestId('start-controls')).not.toBeInTheDocument();
    });

    it.each([
      ['alone', 1, [mine]],
      ['beside others', 3, [other, mine]],
    ])('tells who only wants to start one about my own session, %s, and does not show it', (_name, limit, usages) => {
      parallel.value = response([], limit);
      const onOwnSession = vi.fn();
      const resource = createMockResource({ id: 7, supervisionMode: SupervisionMode.INTRODUCTION_REQUIRED });
      const start = () => <ResourceUsageSession resourceId={7} resource={resource} onOwnSession={onOwnSession} />;
      const { rerender } = render(start());
      expect(screen.getByTestId('start-controls')).toBeInTheDocument();
      expect(onOwnSession).not.toHaveBeenCalled();

      parallel.value = response(usages, limit);
      rerender(start());
      rerender(start());
      expect(onOwnSession).toHaveBeenCalledTimes(1);
      expect(screen.queryByTestId('active-session')).not.toBeInTheDocument();
      expect(screen.queryByTestId('start-controls')).not.toBeInTheDocument();
    });

    it('shows my own session next to the others after the limit was lowered to 1', () => {
      parallel.value = response([other, mine], 1);

      renderSession(SupervisionMode.INTRODUCTION_REQUIRED);

      expect(screen.getByTestId('active-session')).toHaveAttribute('data-usage-id', '8');
      expect(screen.getByTestId('parallel-sessions')).toHaveAttribute('data-others', '1');
    });
  });
});

describe('ResourceUsageSession without the maintenance module', () => {
  beforeEach(() => {
    license.status = 'missing';
    loading.activeSession = false;
    loading.canControl = false;
    loading.introducers = false;
    loading.maintenances = false;
    canControl.value = true;
    activeSession.value = null;
    parallel.value = null;
    // A window that is running now; without the module it neither blocks nor is asked for.
    maintenances.value = [{ id: 1, startTime: '2030-06-01T11:00:00Z', endTime: null }];
  });
  afterEach(() => {
    license.status = 'licensed';
    maintenances.value = [];
    cleanup();
  });

  it('requests no maintenance windows and offers the start controls', () => {
    renderSession(SupervisionMode.INTRODUCTION_REQUIRED);

    expect(maintenances.enabled).toBe(false);
    expect(screen.queryByTestId('maintenance-in-progress')).not.toBeInTheDocument();
    expect(screen.getByTestId('start-controls')).toBeInTheDocument();
  });
});
