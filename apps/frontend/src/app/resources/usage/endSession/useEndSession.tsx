import { useCallback, useEffect, useRef, useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import {
  ApiError,
  EndedResourceUsage,
  EndUsageSessionDto,
  useFindMaintenancesKey,
  useListMaintenanceRequestsKey,
  UseResourceUsageGetActiveSessionKeyFn,
  useResourceUsageEndSession,
} from '@attraccess/react-query-client';
import { useTranslations } from '@attraccess/plugins-frontend-ui';
import { useToastMessage } from '../../../../components/toastProvider';
import { useRefreshNetworkRestrictionOnError } from '../../../../hooks/useRefreshNetworkRestrictionOnError';
import API_ERROR_TRANSLATIONS_DE from '../../../../global-translations/api-errors.de.json';
import API_ERROR_TRANSLATIONS_EN from '../../../../global-translations/api-errors.en.json';
import { useDeviceFailureText } from '../deviceFailure/useDeviceFailureText';
import { EndSessionFailedDialog } from './EndSessionFailedDialog';
import { getSessionEndFailure, SessionEndFailure } from './getSessionEndFailure';
import en from './en.json';
import de from './de.json';

export interface EndSessionRequest {
  resourceId: number;
  body: EndUsageSessionDto;
  /** Named in the dialog and the messages; for pages that show more than one machine. */
  resourceName?: string;
}

interface FailedEnd extends EndSessionRequest {
  failure: SessionEndFailure;
  /** How many tries of this dialog failed: a repeated failure has to look different from no reaction. */
  tries: number;
}

interface Options {
  /** The session is over, whichever way: refresh what shows it. */
  onEnded: (ended: EndedResourceUsage, request: EndSessionRequest) => void;
  /** Reports a plain success. An end despite a device that did not do its part is reported here instead. */
  onSuccess?: (request: EndSessionRequest) => void;
  /** The dialog for a failed end opens, e.g. to close the caller's own dialog. */
  onDeviceFailure?: () => void;
  /** Any other refusal; by default it shows as a toast. `isRetry`: the try came from the dialog. */
  onError?: (error: ApiError, isRetry: boolean) => void;
}

/** The server is busy or restarting: the same try may work in a moment. */
const TEMPORARY_REFUSALS = new Set([409, 502, 503, 504]);

const variablesOf = ({ resourceId, body }: EndSessionRequest) => ({ path: { resourceId }, body });

/**
 * Ends a session, for every place that can: when a device does not do its part it opens the dialog with Retry,
 * Contact manager and Force end. Retry sends the same notes, form answers and "Is the machine OK?" answer again.
 * Render `dialog` next to the control.
 *
 * The options run as hook-level mutation callbacks, so they still run when the caller unmounts before the reply.
 */
export function useEndSession(options: Options) {
  const { t, tExists } = useTranslations({
    en: { ...en, api: API_ERROR_TRANSLATIONS_EN },
    de: { ...de, api: API_ERROR_TRANSLATIONS_DE },
  });
  const toast = useToastMessage();
  const queryClient = useQueryClient();
  const refreshNetworkRestriction = useRefreshNetworkRestrictionOnError();
  // Several when more than one session was to end at once; the dialog goes through them one by one.
  const [failedEnds, setFailedEnds] = useState<FailedEnd[]>([]);
  // Kept here, not in the dialog: whoever closes it and tries again must not send the message twice.
  const [contactedFor, setContactedFor] = useState<ReadonlySet<number>>(new Set());
  const optionsRef = useRef(options);
  optionsRef.current = options;
  // The mutation's callbacks get its variables only.
  const running = useRef(new Map<number, { resourceName?: string; isRetry: boolean }>());
  // A double click comes before `isPending` renders; its second click must not count as one more try.
  const isTryingAgain = useRef(false);
  // For the dialog's own tries only: `isPending` is also true while the caller ends other sessions.
  const [isRetrying, setIsRetrying] = useState(false);
  const { describe } = useDeviceFailureText();
  const isMounted = useRef(true);
  useEffect(() => {
    isMounted.current = true;
    return () => {
      isMounted.current = false;
    };
  }, []);
  const requestOf = ({ path: { resourceId }, body }: ReturnType<typeof variablesOf>): EndSessionRequest => ({
    resourceId,
    body,
    resourceName: running.current.get(resourceId)?.resourceName,
  });

  const removeFailedEnd = useCallback(
    (request: EndSessionRequest) =>
      setFailedEnds((current) => current.filter(({ resourceId }) => resourceId !== request.resourceId)),
    [],
  );

  const { mutateAsync, isPending } = useResourceUsageEndSession(undefined, {
    // Offline, fail at once: a paused request would lock the dialog and end the session unannounced later on.
    networkMode: 'always',
    onSuccess: (ended, variables) => {
      const request = requestOf(variables);
      removeFailedEnd(request);
      optionsRef.current.onEnded(ended, request);
      if (!ended?.endedDespite) {
        optionsRef.current.onSuccess?.(request);
        return;
      }
      // The end may have put the machine in maintenance, or asked for one.
      void queryClient.invalidateQueries({ queryKey: [useFindMaintenancesKey] });
      void queryClient.invalidateQueries({ queryKey: [useListMaintenanceRequestsKey] });
      toast.warning({
        title: request.resourceName ? t('ended.titleNamed', { machine: request.resourceName }) : t('ended.title'),
        description: t(`ended.${ended.endedDespite}`),
        duration: 15_000,
      });
    },
    onError: (error, variables) => {
      const request = requestOf(variables);
      const failure = getSessionEndFailure(error);
      if (failure && !isMounted.current) {
        // The user went on to another page, where the dialog cannot open. They must not believe that the session ended.
        const { title, description } = describe(failure, 'end');
        toast.error({
          title: request.resourceName ? t('titleNamed', { machine: request.resourceName }) : title,
          description,
          duration: 15_000,
        });
        return;
      }
      if (failure) {
        setFailedEnds((current) => {
          const index = current.findIndex(({ resourceId }) => resourceId === request.resourceId);
          const failedEnd = { ...request, failure, tries: index < 0 ? 1 : current[index].tries + 1 };
          return index < 0 ? [...current, failedEnd] : current.map((known, i) => (i === index ? failedEnd : known));
        });
        optionsRef.current.onDeviceFailure?.();
        return;
      }
      const isRetry = running.current.get(request.resourceId)?.isRetry ?? false;
      // No answer from the server (how fetch reports it): the dialog stays, so that the next try needs no answers again.
      if (error instanceof TypeError && (isRetry || !optionsRef.current.onError)) {
        toast.error({ title: t('noConnection.title'), description: t('noConnection.description') });
        return;
      }
      if (!isRetry || !TEMPORARY_REFUSALS.has((error as ApiError).status)) {
        removeFailedEnd(request);
        // The session may have ended or changed meanwhile.
        void queryClient.invalidateQueries({
          queryKey: UseResourceUsageGetActiveSessionKeyFn({ path: { resourceId: request.resourceId } }),
        });
      }
      refreshNetworkRestriction(error);
      if (optionsRef.current.onError) {
        optionsRef.current.onError(error as ApiError, isRetry);
      } else toast.apiError({ error: error as ApiError, t, tExists, baseTranslationKey: 'api' });
    },
  });

  const run = useCallback(
    (request: EndSessionRequest, isRetry: boolean) => {
      running.current.set(request.resourceId, { resourceName: request.resourceName, isRetry });
      return mutateAsync(variablesOf(request));
    },
    [mutateAsync],
  );
  /** Rejects when the session was not ended; the hook has reported it by then, unless `onError` is given. */
  const endAsync = useCallback((request: EndSessionRequest) => run(request, false), [run]);
  const end = useCallback((request: EndSessionRequest) => void endAsync(request).catch(() => undefined), [endAsync]);

  const [failedEnd] = failedEnds;
  const tryAgain = async (force?: true) => {
    if (!failedEnd || isTryingAgain.current) return;
    const { resourceId, resourceName, body, failure } = failedEnd;
    // By id: whoever starts next must not lose their session to this dialog.
    const nextBody = { ...body, usageId: failure.usageId, ...(force && { force }) };
    isTryingAgain.current = true;
    setIsRetrying(true);
    try {
      await run({ resourceId, resourceName, body: nextBody }, true);
    } finally {
      isTryingAgain.current = false;
      setIsRetrying(false);
    }
  };

  const dialog = failedEnd && (
    <EndSessionFailedDialog
      key={failedEnd.failure.usageId}
      resourceId={failedEnd.resourceId}
      resourceName={failedEnd.resourceName}
      failure={failedEnd.failure}
      isRepeated={failedEnd.tries > 1}
      isPending={isRetrying}
      isContacted={contactedFor.has(failedEnd.failure.usageId)}
      onRetry={() => void tryAgain().catch(() => undefined)}
      onForceEnd={() => tryAgain(true)}
      onContacted={(usageId) => setContactedFor((current) => new Set(current).add(usageId))}
      onClose={() => removeFailedEnd(failedEnd)}
    />
  );

  return { end, endAsync, isPending, dialog };
}
