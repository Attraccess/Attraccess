import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import type { ApiError, FlowEditSessionDto, FlowTestStateDto } from '@attraccess/react-query-client';
import { useTranslations } from '@attraccess/plugins-frontend-ui';
import { useToastMessage } from '../../../../../components/toastProvider';
import { getApiErrorCode } from '../../../../../utils/apiError';
import API_ERROR_TRANSLATIONS_DE from '../../../../../global-translations/api-errors.de.json';
import API_ERROR_TRANSLATIONS_EN from '../../../../../global-translations/api-errors.en.json';
import type { FlowOwner } from '../flowOwner';
import { flowCanvasKey } from './flowCanvasKey';
import { flowEditSessionApi, flowEditSessionKey } from './flowEditSessionApi';
import type { FlowEditMode, FlowEditSessionContextType, FlowTestDraft } from './flowEditSessionContext';
import { isTestActive } from './testPhase';
import de from './de.json';
import en from './en.json';

/** The lease lasts 90 s after its last renewal; renewing every 15 s survives several missed renewals. */
export const EDIT_HEARTBEAT_MS = 15_000;
/** How often a view-only page asks who edits the flow. */
export const VIEW_POLL_MS = 15_000;
/** How often a page with an armed test asks how the test is doing. */
export const TEST_POLL_MS = 2_000;

const EDITED_BY_OTHER = 'FLOW_EDITED_BY_OTHER';
const NOT_IN_EDIT_MODE = 'FLOW_NOT_IN_EDIT_MODE';
const DEFAULT_LEASE_MS = 90_000;

/** The status a 409 FLOW_EDITED_BY_OTHER describes, so the page shows who edits at once. */
function statusOfConflict(error: unknown): FlowEditSessionDto | null {
  if (getApiErrorCode(error as ApiError) !== EDITED_BY_OTHER) return null;
  const body = (error as ApiError).body as { holder?: { userId: number; displayName: string }; since?: string };
  if (!body.holder) return null;
  const since = body.since ?? new Date().toISOString();
  return {
    lease: {
      holder: body.holder,
      startedAt: since,
      expiresAt: new Date(Date.now() + DEFAULT_LEASE_MS).toISOString(),
      test: null,
    },
    isMine: false,
    leaseMs: DEFAULT_LEASE_MS,
  };
}

/** The refusal says that this page no longer holds the lease (it ran out, or someone else holds it now). */
const isLeaseLost = (error: unknown) => {
  const code = getApiErrorCode(error as ApiError);
  return code === EDITED_BY_OTHER || code === NOT_IN_EDIT_MODE;
};

const sameTest = (a: FlowTestStateDto | null, b: FlowTestStateDto | null) =>
  a === b || (a !== null && b !== null && JSON.stringify(a) === JSON.stringify(b));

/**
 * Edit mode of one flow: who edits it, entering and leaving edit mode, the heartbeat that keeps the lease while this
 * page edits, and tests of the unsaved canvas. The page leaves edit mode when it goes away (unmount, pagehide); when
 * that request does not get through, the lease runs out by itself. The page provides the result through
 * `FlowEditSessionContext`.
 */
export function useFlowEditSessionState(owner: FlowOwner, enabled = true): FlowEditSessionContextType {
  const queryClient = useQueryClient();
  const toast = useToastMessage();
  const { t, tExists } = useTranslations({
    en: { ...en, api: API_ERROR_TRANSLATIONS_EN },
    de: { ...de, api: API_ERROR_TRANSLATIONS_DE },
  });
  const api = useMemo(() => flowEditSessionApi(owner), [owner]);
  const queryKey = useMemo(() => flowEditSessionKey(owner), [owner]);
  const canvasKey = useMemo(() => flowCanvasKey(owner), [owner]);
  const [editing, setEditing] = useState(false);
  const editingRef = useRef(false);
  editingRef.current = editing;
  const [isEntering, setIsEntering] = useState(false);
  const [isStartingTest, setIsStartingTest] = useState(false);
  const [lastTest, setLastTest] = useState<FlowTestStateDto | null>(null);
  const [canvasRevision, setCanvasRevision] = useState(0);
  // While a save or leave request is on its way, no renewal may start: it could pause the flow again afterwards.
  const heartbeatHeld = useRef(false);
  // The renewal on its way, if any; it never rejects.
  const renewal = useRef<Promise<void> | null>(null);
  // When the lease runs out at the latest, by this page's clock: the time the last granting request was sent plus the
  // lease length. The server granted it later than that, so this never outlasts the server's lease.
  const leaseRunsOutAt = useRef(0);
  const leaseGranted = useCallback((sentAt: number, next: FlowEditSessionDto) => {
    leaseRunsOutAt.current = sentAt + next.leaseMs;
  }, []);

  const { data: status } = useQuery({
    queryKey,
    queryFn: api.status,
    enabled,
    // Only polled; edit mode renews instead, and its answers update the status.
    refetchInterval: (query) => {
      const test = query.state.data?.isMine ? query.state.data.lease?.test : null;
      if (test && isTestActive(test, Date.now())) return TEST_POLL_MS;
      return editingRef.current ? false : VIEW_POLL_MS;
    },
  });
  const setStatus = useCallback(
    (next: FlowEditSessionDto) => queryClient.setQueryData(queryKey, next),
    [queryClient, queryKey],
  );
  const showError = useCallback(
    (error: unknown) => toast.apiError({ error: error as ApiError, t, tExists, baseTranslationKey: 'api' }),
    [toast, t, tExists],
  );

  /**
   * Asks for the saved canvas again: someone else may have saved it since this page loaded it. When it changed,
   * `canvasRevision` grows, so an editor that does not follow the saved canvas by itself (the wizard) starts again.
   */
  const refreshCanvas = useCallback(async () => {
    const before = queryClient.getQueryData(canvasKey);
    await queryClient.refetchQueries({ queryKey: canvasKey, exact: true, type: 'active' }).catch(() => undefined);
    if (queryClient.getQueryData(canvasKey) !== before) setCanvasRevision((revision) => revision + 1);
  }, [queryClient, canvasKey]);

  const test = status?.isMine ? (status.lease?.test ?? null) : null;
  useEffect(() => {
    if (test) setLastTest((previous) => (sameTest(previous, test) ? previous : test));
  }, [test]);

  const stopEditing = useCallback(() => {
    editingRef.current = false;
    setEditing(false);
  }, []);

  /** Someone else holds the lease now (it ran out while the page slept): back to view-only. */
  const lostLease = useCallback(
    (error: unknown) => {
      stopEditing();
      const conflict = statusOfConflict(error);
      if (conflict) setStatus(conflict);
      else void queryClient.invalidateQueries({ queryKey });
    },
    [queryClient, queryKey, setStatus, stopEditing],
  );

  // A status that says the lease is gone (it ran out, or someone else holds it now) ends edit mode here too.
  const leaseLost = editing && status !== undefined && !status.isMine;
  useEffect(() => {
    if (leaseLost) stopEditing();
  }, [leaseLost, stopEditing]);

  // Someone else stopped editing: they may have saved, and this page shows the flow as it is now.
  const othersHolderId = status?.lease && !status.isMine ? status.lease.holder.userId : null;
  const previousOthersHolderId = useRef<number | null>(null);
  useEffect(() => {
    const before = previousOthersHolderId.current;
    previousOthersHolderId.current = othersHolderId;
    if (before !== null && othersHolderId === null) void refreshCanvas();
  }, [othersHolderId, refreshCanvas]);

  const enter = useCallback(async (): Promise<boolean> => {
    setIsEntering(true);
    try {
      const sentAt = Date.now();
      const next = await api.enter();
      leaseGranted(sentAt, next);
      // The canvas shown may be older than the last save of someone else; editing it would overwrite that save.
      await refreshCanvas();
      heartbeatHeld.current = false;
      setStatus(next);
      editingRef.current = true;
      setEditing(true);
      return true;
    } catch (error) {
      const conflict = statusOfConflict(error);
      if (conflict) setStatus(conflict);
      else showError(error);
      return false;
    } finally {
      setIsEntering(false);
    }
  }, [api, setStatus, showError, refreshCanvas, leaseGranted]);

  /** Stops the heartbeat and waits for a renewal on its way, so none arrives after the next request. */
  const holdHeartbeat = useCallback(async () => {
    heartbeatHeld.current = true;
    await renewal.current;
  }, []);

  const leave = useCallback(async () => {
    stopEditing();
    await holdHeartbeat();
    try {
      setStatus(await api.leave());
    } catch {
      // The lease runs out by itself; the status poll shows the flow as it is.
      void queryClient.invalidateQueries({ queryKey });
    }
  }, [api, setStatus, queryClient, queryKey, stopEditing, holdHeartbeat]);

  const onSaved = useCallback(() => {
    stopEditing();
    void queryClient.invalidateQueries({ queryKey });
  }, [queryClient, queryKey, stopEditing]);

  const onSaveFailed = useCallback(
    (error: unknown) => {
      // The lease is gone: back to view-only at once. The save error tells to choose "Edit" again.
      if (isLeaseLost(error)) lostLease(error);
      // Any other refusal leaves the page in edit mode: renewing goes on.
      else heartbeatHeld.current = false;
    },
    [lostLease],
  );

  const showLeaseRanOut = useCallback(
    () => toast.warning({ title: t('edit.leaseRanOut.title'), description: t('edit.leaseRanOut.description') }),
    [toast, t],
  );

  /** Edit mode ended while no other request releases the lease: release it, so the flow is not left paused. */
  const releaseLeftLease = useCallback(() => {
    void api
      .leave({ keepalive: true })
      .catch(() => undefined)
      .finally(() => void queryClient.invalidateQueries({ queryKey }));
  }, [api, queryClient, queryKey]);

  // The heartbeat: the flow stays paused only while this page renews the lease.
  useEffect(() => {
    if (!editing) return;
    const renew = () => {
      if (heartbeatHeld.current || !editingRef.current || renewal.current) return;
      const sentAt = Date.now();
      const request = api.renew().then(
        (next) => {
          // Edit mode ended while the renewal was on its way (its lease ran out here, a refusal), and the renewal
          // paused the flow again. A leave or a save on its way (they hold the heartbeat) releases it anyway.
          if (!editingRef.current) {
            if (!heartbeatHeld.current) releaseLeftLease();
            return;
          }
          leaseGranted(sentAt, next);
          setStatus(next);
        },
        (error: unknown) => {
          // Any other failure (offline, a restart) is tried again with the next renewal.
          if (!isLeaseLost(error)) return;
          // Released (Save, Stop editing in another tab) or taken by someone else: never re-pause the flow.
          lostLease(error);
          // Refused because the lease ran out (the page slept, renewals did not get through): say why editing ended.
          const ranOut = getApiErrorCode(error as ApiError) === NOT_IN_EDIT_MODE;
          if (ranOut && Date.now() >= leaseRunsOutAt.current) showLeaseRanOut();
        },
      );
      renewal.current = request.finally(() => {
        renewal.current = null;
      });
    };
    const timer = setInterval(renew, EDIT_HEARTBEAT_MS);
    // Back from the back/forward cache, or a tab in the background again in front: timers may have slept, and the
    // lease may be about to run out.
    // Leaving the page released the lease (pagehide): the renewal is refused and the page shows the flow view-only.
    const onPageShow = (event: PageTransitionEvent) => {
      if (!event.persisted) return;
      heartbeatHeld.current = false;
      renew();
    };
    const onVisibilityChange = () => {
      if (document.visibilityState === 'visible') renew();
    };
    window.addEventListener('pageshow', onPageShow);
    document.addEventListener('visibilitychange', onVisibilityChange);
    return () => {
      clearInterval(timer);
      window.removeEventListener('pageshow', onPageShow);
      document.removeEventListener('visibilitychange', onVisibilityChange);
    };
  }, [editing, api, setStatus, lostLease, leaseGranted, releaseLeftLease, showLeaseRanOut]);

  // Renewals that do not get through (offline, a restart) let the lease run out, and the flow runs again: the page
  // must not go on saying that it is paused.
  useEffect(() => {
    if (!editing) return;
    let timer: ReturnType<typeof setTimeout>;
    let active = true;
    const check = async () => {
      const left = leaseRunsOutAt.current - Date.now();
      // A renewal moved the end on (or a save holds the heartbeat; it ends edit mode either way): look again then.
      if (left > 0 || heartbeatHeld.current) {
        timer = setTimeout(() => void check(), left > 0 ? left : EDIT_HEARTBEAT_MS / 3);
        return;
      }
      // A renewal on its way may still move the end on. While it is on its way no other starts, and once it is back
      // this goes on before any timer: no renewal can start in between.
      await renewal.current;
      if (!active || !editingRef.current) return;
      if (leaseRunsOutAt.current > Date.now() || heartbeatHeld.current) {
        void check();
        return;
      }
      stopEditing();
      showLeaseRanOut();
      // The server may still count the lease (a renewal got through after all): release it, so the flow runs.
      releaseLeftLease();
    };
    void check();
    return () => {
      active = false;
      clearTimeout(timer);
    };
  }, [editing, stopEditing, showLeaseRanOut, releaseLeftLease]);

  // Leaving the page ends edit mode at once; `keepalive` lets the request outlive the page.
  useEffect(() => {
    const leaveNow = () => {
      if (!editingRef.current) return;
      heartbeatHeld.current = true;
      void api.leave({ keepalive: true }).catch(() => undefined);
    };
    window.addEventListener('pagehide', leaveNow);
    return () => {
      window.removeEventListener('pagehide', leaveNow);
      leaveNow();
    };
  }, [api]);

  const startTest = useCallback(
    async (draft: FlowTestDraft, targetNodeId?: string) => {
      setIsStartingTest(true);
      try {
        const next = await api.startTest({ ...draft, ...(targetNodeId && { targetNodeId }) });
        setStatus(next);
        if (next.lease?.test) setLastTest(next.lease.test);
      } catch (error) {
        if (isLeaseLost(error)) lostLease(error);
        showError(error);
      } finally {
        setIsStartingTest(false);
      }
    },
    [api, setStatus, lostLease, showError],
  );

  const cancelTest = useCallback(async () => {
    try {
      setStatus(await api.cancelTest());
    } catch (error) {
      showError(error);
    }
  }, [api, setStatus, showError]);

  const lease = status?.lease ?? null;
  const othersLease = lease && !status?.isMine ? lease : null;
  const mode: FlowEditMode = editing ? 'edit' : othersLease ? 'locked' : status ? 'view' : 'loading';

  return useMemo(
    () => ({
      mode,
      readOnly: mode !== 'edit',
      holder:
        mode === 'locked' && othersLease
          ? { displayName: othersLease.holder.displayName, since: othersLease.startedAt }
          : null,
      isEntering,
      enter,
      leave,
      beforeSave: holdHeartbeat,
      onSaved,
      onSaveFailed,
      canvasRevision,
      test: mode === 'edit' ? test : null,
      lastTest,
      isStartingTest,
      startTest,
      cancelTest,
    }),
    [
      mode,
      othersLease,
      isEntering,
      enter,
      leave,
      holdHeartbeat,
      onSaved,
      onSaveFailed,
      canvasRevision,
      test,
      lastTest,
      isStartingTest,
      startTest,
      cancelTest,
    ],
  );
}
