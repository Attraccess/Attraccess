import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import type { ApiError, FlowEditSessionDto, FlowTestStateDto } from '@attraccess/react-query-client';
import { useTranslations } from '@attraccess/plugins-frontend-ui';
import { useToastMessage } from '../../../../../components/toastProvider';
import { getApiErrorCode } from '../../../../../utils/apiError';
import API_ERROR_TRANSLATIONS_DE from '../../../../../global-translations/api-errors.de.json';
import API_ERROR_TRANSLATIONS_EN from '../../../../../global-translations/api-errors.en.json';
import type { FlowOwner } from '../flowOwner';
import { flowEditSessionApi, flowEditSessionKey } from './flowEditSessionApi';
import type { FlowEditMode, FlowEditSessionContextType, FlowTestDraft } from './flowEditSessionContext';
import de from './de.json';
import en from './en.json';

/** The lease lasts 60 s after its last renewal; renewing every 20 s survives a missed renewal or two. */
export const EDIT_HEARTBEAT_MS = 20_000;
/** How often a view-only page asks who edits the flow. */
export const VIEW_POLL_MS = 15_000;
/** How often a page with an armed test asks how the test is doing. */
export const TEST_POLL_MS = 2_000;

const EDITED_BY_OTHER = 'FLOW_EDITED_BY_OTHER';
const NOT_IN_EDIT_MODE = 'FLOW_NOT_IN_EDIT_MODE';
const DEFAULT_LEASE_MS = 60_000;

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
  const [editing, setEditing] = useState(false);
  const editingRef = useRef(false);
  editingRef.current = editing;
  const [isEntering, setIsEntering] = useState(false);
  const [isStartingTest, setIsStartingTest] = useState(false);
  const [lastTest, setLastTest] = useState<FlowTestStateDto | null>(null);

  const { data: status } = useQuery({
    queryKey,
    queryFn: api.status,
    enabled,
    // Only polled; edit mode renews instead, and its answers update the status.
    refetchInterval: (query) => {
      const test = query.state.data?.isMine ? query.state.data.lease?.test : null;
      if (test && !test.finishedAt && Date.parse(test.expiresAt) > Date.now()) return TEST_POLL_MS;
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

  const test = status?.isMine ? (status.lease?.test ?? null) : null;
  useEffect(() => {
    if (test) setLastTest((previous) => (sameTest(previous, test) ? previous : test));
  }, [test]);

  /** Someone else holds the lease now (it ran out while the page slept): back to view-only. */
  const lostLease = useCallback(
    (error: unknown) => {
      setEditing(false);
      const conflict = statusOfConflict(error);
      if (conflict) setStatus(conflict);
      else void queryClient.invalidateQueries({ queryKey });
    },
    [queryClient, queryKey, setStatus],
  );

  // A status that says the lease is gone (it ran out, or someone else holds it now) ends edit mode here too.
  const leaseLost = editing && status !== undefined && !status.isMine;
  useEffect(() => {
    if (leaseLost) setEditing(false);
  }, [leaseLost]);

  const enter = useCallback(async () => {
    setIsEntering(true);
    try {
      setStatus(await api.enter());
      setEditing(true);
    } catch (error) {
      const conflict = statusOfConflict(error);
      if (conflict) setStatus(conflict);
      else showError(error);
    } finally {
      setIsEntering(false);
    }
  }, [api, setStatus, showError]);

  const leave = useCallback(async () => {
    setEditing(false);
    try {
      setStatus(await api.leave());
    } catch {
      // The lease runs out by itself; the status poll shows the flow as it is.
      void queryClient.invalidateQueries({ queryKey });
    }
  }, [api, setStatus, queryClient, queryKey]);

  const onSaved = useCallback(() => {
    setEditing(false);
    void queryClient.invalidateQueries({ queryKey });
  }, [queryClient, queryKey]);

  // The heartbeat: the flow stays paused only while this page renews the lease.
  useEffect(() => {
    if (!editing) return;
    const renew = () => {
      api.enter().then(setStatus, (error: unknown) => {
        if (getApiErrorCode(error as ApiError) === EDITED_BY_OTHER) lostLease(error);
        // Any other failure (offline, a restart) is tried again with the next renewal.
      });
    };
    const timer = setInterval(renew, EDIT_HEARTBEAT_MS);
    // Back from the back/forward cache: the lease may be about to run out.
    const onPageShow = (event: PageTransitionEvent) => {
      if (event.persisted) renew();
    };
    window.addEventListener('pageshow', onPageShow);
    return () => {
      clearInterval(timer);
      window.removeEventListener('pageshow', onPageShow);
    };
  }, [editing, api, setStatus, lostLease]);

  // Leaving the page ends edit mode at once; `keepalive` lets the request outlive the page.
  useEffect(() => {
    const leaveNow = () => {
      if (editingRef.current) void api.leave({ keepalive: true }).catch(() => undefined);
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
        const code = getApiErrorCode(error as ApiError);
        if (code === EDITED_BY_OTHER || code === NOT_IN_EDIT_MODE) lostLease(error);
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
      onSaved,
      test: mode === 'edit' ? test : null,
      lastTest,
      isStartingTest,
      startTest,
      cancelTest,
    }),
    [mode, othersLease, isEntering, enter, leave, onSaved, test, lastTest, isStartingTest, startTest, cancelTest],
  );
}
