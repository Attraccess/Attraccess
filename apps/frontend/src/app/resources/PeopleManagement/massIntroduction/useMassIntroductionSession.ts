// State machine for the mass-introduction tab of the grant-introduction drawer
// FEATURE: ATT-1151 Mass introduction
import { useCallback, useEffect, useRef, useState } from 'react';
import {
  ApiError,
  MassIntroductionEndReason,
  MassIntroductionLiveEventDto,
  MassIntroductionLiveEventType,
  MassIntroductionSessionDto,
  useMassIntroductionCancel,
  useMassIntroductionStart,
  massIntroductionGet,
  massIntroductionCancel,
} from '@attraccess/react-query-client';
import { useTranslations } from '@attraccess/plugins-frontend-ui';
import { useLiveUpdates } from '../../../../utils/live-updates';
import { useToastMessage } from '../../../../components/toastProvider';
import API_ERROR_TRANSLATIONS_DE from '../../../../global-translations/api-errors.de.json';
import API_ERROR_TRANSLATIONS_EN from '../../../../global-translations/api-errors.en.json';
import { useInvalidatePeopleIntroductions } from '../useInvalidatePeopleIntroductions';
import { PeopleTarget } from '../types';

export type MassIntroductionPhase = 'setup' | 'active' | 'ended';
/** `unknown`: the server no longer knows the session (e.g. it ended while the stream was down). */
export type MassIntroductionEndState = MassIntroductionEndReason | 'unknown';

export function secondsUntil(timestamp: string): number {
  return Math.max(0, Math.ceil((new Date(timestamp).getTime() - Date.now()) / 1000));
}

/** A mass-introduction session as the drawer tabs, the panel content and the footer actions see it. */
export interface MassIntroductionSessionState {
  phase: MassIntroductionPhase;
  session: MassIntroductionSessionDto | null;
  endReason: MassIntroductionEndState | null;
  secondsLeft: number;
  isStarting: boolean;
  /** Starts a session for the target, optionally on a reader's display. */
  start: (readerId?: number) => void;
  cancel: () => void;
  reset: () => void;
}

/** Shared by IntroductionTabs, MassIntroductionContent and MassIntroductionActions, which all follow the same running session. */
export function useMassIntroductionSession(target: PeopleTarget): MassIntroductionSessionState {
  const invalidateIntroductions = useInvalidatePeopleIntroductions(target);
  const toast = useToastMessage();
  const { t, tExists } = useTranslations({
    en: { api: API_ERROR_TRANSLATIONS_EN },
    de: { api: API_ERROR_TRANSLATIONS_DE },
  });
  const [session, setSession] = useState<MassIntroductionSessionDto | null>(null);
  const [endReason, setEndReason] = useState<MassIntroductionEndState | null>(null);
  const [secondsLeft, setSecondsLeft] = useState(0);
  // Bumped when fetching the next join code failed, to schedule another attempt.
  const [refreshRetry, setRefreshRetry] = useState(0);

  // The id of the session that is still running server-side, as far as this drawer knows.
  const activeSessionIdRef = useRef<string | null>(null);
  const sessionRef = useRef<MassIntroductionSessionDto | null>(null);

  const phase: MassIntroductionPhase = endReason ? 'ended' : session ? 'active' : 'setup';

  const applySession = useCallback(
    (next: MassIntroductionSessionDto) => {
      const previous = sessionRef.current;
      sessionRef.current = next;
      setSession(next);
      const knownUserIds = new Set(previous?.participants.map((participant) => participant.userId));
      next.participants
        .filter((participant) => !knownUserIds.has(participant.userId))
        .forEach((participant) => invalidateIntroductions(participant.userId));
    },
    [invalidateIntroductions],
  );

  const markEnded = useCallback((reason: MassIntroductionEndState) => {
    activeSessionIdRef.current = null;
    setEndReason(reason);
  }, []);

  // Set while the drawer is closed: a start that finishes afterwards must not leave a QR code running.
  const unmountedRef = useRef(false);

  const startMutation = useMassIntroductionStart(undefined, {
    onSuccess: (started) => {
      if (unmountedRef.current) {
        // React Query still reports a start that finishes after the drawer closed; end it right away
        // (with the plain service call, the mutation hook is gone).
        void massIntroductionCancel({ path: { sessionId: started.id }, throwOnError: true })
          .then(({ data }) => data)
          .catch(() => undefined);
        return;
      }
      activeSessionIdRef.current = started.id;
      sessionRef.current = null;
      setEndReason(null);
      setSecondsLeft(secondsUntil(started.expiresAt));
      applySession(started);
    },
    // E.g. READER_FIRMWARE_UPDATE_REQUIRED or READER_BUSY: say why in the user's language.
    onError: (error) => toast.apiError({ error: error as ApiError, t, tExists, baseTranslationKey: 'api' }),
  });
  const { mutate: cancelMutate } = useMassIntroductionCancel(undefined, {
    // Offline, the running QR code is still ended once the connection is back.
    networkMode: 'online',
  });
  // The unmount cleanup below must not re-run (and cancel early) if the mutate identity ever changes.
  const cancelMutateRef = useRef(cancelMutate);
  cancelMutateRef.current = cancelMutate;

  const start = useCallback(
    (readerId?: number) => {
      startMutation.mutate({
        body: {
          ...(target.type === 'resource' ? { resourceId: target.id } : { resourceGroupId: target.id }),
          ...(readerId !== undefined ? { readerId } : {}),
        },
      });
    },
    [startMutation, target.id, target.type],
  );

  /** Ends the session server-side if it is still running; safe to call repeatedly. */
  const cancel = useCallback(() => {
    const sessionId = activeSessionIdRef.current;
    if (!sessionId) return;
    activeSessionIdRef.current = null;
    cancelMutate({ path: { sessionId } });
    setEndReason(MassIntroductionEndReason.CANCELLED);
  }, [cancelMutate]);

  /** Back to the setup step, e.g. to create a fresh QR code after the previous one ended. */
  const reset = useCallback(() => {
    cancel();
    sessionRef.current = null;
    setSession(null);
    setEndReason(null);
  }, [cancel]);

  // Closing the drawer or navigating away must not leave a QR code (and reader) running.
  useEffect(() => {
    unmountedRef.current = false;
    return () => {
      unmountedRef.current = true;
      const sessionId = activeSessionIdRef.current;
      if (sessionId) {
        activeSessionIdRef.current = null;
        cancelMutateRef.current({ path: { sessionId } });
      }
    };
  }, []);

  const expiresAt = phase === 'active' ? session?.expiresAt : undefined;
  useEffect(() => {
    if (!expiresAt) return;
    const tick = () => {
      const remaining = secondsUntil(expiresAt);
      setSecondsLeft(remaining);
      // The server expires the session by itself; nothing to cancel.
      if (remaining <= 0) markEnded(MassIntroductionEndReason.EXPIRED);
      return remaining;
    };
    if (tick() <= 0) return;
    const interval = setInterval(() => {
      if (tick() <= 0) clearInterval(interval);
    }, 1000);
    return () => clearInterval(interval);
  }, [expiresAt, markEnded]);

  const handleLiveEvent = useCallback(
    (event: MassIntroductionLiveEventDto) => {
      if (!activeSessionIdRef.current || event.sessionId !== activeSessionIdRef.current) return;
      if (event.type === MassIntroductionLiveEventType.UPDATED && event.session) {
        applySession(event.session);
      } else if (event.type === MassIntroductionLiveEventType.ENDED) {
        markEnded(event.reason ?? 'unknown');
      }
    },
    [applySession, markEnded],
  );

  // Events may have been missed while the stream was down: resync from the server.
  const resync = useCallback(() => {
    const sessionId = activeSessionIdRef.current;
    if (!sessionId) return;
    massIntroductionGet({ path: { sessionId }, throwOnError: true })
      .then(({ data }) => data)
      .then(
        (current) => {
          if (activeSessionIdRef.current === sessionId) applySession(current);
        },
        (error) => {
          if (activeSessionIdRef.current !== sessionId) return;
          if ((error as ApiError)?.status === 404) markEnded('unknown');
          else setRefreshRetry((attempt) => attempt + 1);
        },
      );
  }, [applySession, markEnded]);

  // The join code changes every 15 seconds so a photo of it cannot be passed on; fetch the next one
  // as soon as it rotates.
  const codeRefreshAt = phase === 'active' ? session?.codeRefreshAt : undefined;
  useEffect(() => {
    if (!codeRefreshAt) return;
    const dueInMs = new Date(codeRefreshAt).getTime() - Date.now();
    const timeout = setTimeout(resync, dueInMs > 0 ? dueInMs + 250 : 2000);
    return () => clearTimeout(timeout);
  }, [codeRefreshAt, refreshRetry, resync]);

  // Subscribed for as long as the drawer is open, so no event right after starting is missed.
  useLiveUpdates({ topic: 'mass-introduction', onUpdate: handleLiveEvent, onReconnect: resync });

  return {
    phase,
    session,
    endReason,
    secondsLeft,
    isStarting: startMutation.isPending,
    start,
    cancel,
    reset,
  };
}
