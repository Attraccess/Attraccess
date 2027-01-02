import { useCallback, useEffect, useRef } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import {
  ApiError,
  StartUsageSessionDto,
  useResourceUsageStartBlockedKey,
  useResourceUsageStartSession,
  UseGetOneResourceByIdKeyFn,
  UseResourceUsageGetActiveSessionKeyFn,
} from '@attraccess/react-query-client';
import { useTranslations } from '@attraccess/plugins-frontend-ui';
import { useToastMessage } from '../../../../components/toastProvider';
import { getApiErrorCode, isNetworkRestrictedError } from '../../../../utils/apiError';
import { useRefreshNetworkRestrictionOnError } from '../../../../hooks/useRefreshNetworkRestrictionOnError';
import API_ERROR_TRANSLATIONS_DE from '../../../../global-translations/api-errors.de.json';
import API_ERROR_TRANSLATIONS_EN from '../../../../global-translations/api-errors.en.json';
import { getConfirmationRequired, getStartBlockedReason, useStartConfirmation } from './useStartConfirmation';

export type StartErrorHandler = (error: ApiError, requestBody: StartUsageSessionDto) => void | Promise<void>;

/** The server's refusal of a start that lacks answers to a form; the start is retried after asking for them. */
export function isFormsMissingError(error: unknown) {
  if (!(error instanceof ApiError) || error.status !== 400) return false;

  return (error.body as { message?: unknown } | undefined)?.message === 'MissingFormSubmissionException';
}

interface Options {
  onSuccess: (requestBody: StartUsageSessionDto) => void;
  /** Errors that are neither a plugin confirmation nor a plugin block. */
  onError: (
    error: ApiError,
    requestBody: StartUsageSessionDto,
    /** The start has its own error handler, which runs after this; never once the start control is gone. */
    hasCallError: boolean,
  ) => void;
  /** The plugin confirmation or block notice just appeared, e.g. to close the caller's own modal. */
  onPluginNotice?: () => void;
}

/** A plugin confirmation or block: shown by the mounted start control, never as a generic error. */
const isPluginStartError = (error: unknown) =>
  getConfirmationRequired(error) !== null || getStartBlockedReason(error) !== null;

/**
 * Starts a session through the plugin pre-start contract. A 409 CONFIRMATION_REQUIRED opens the plugin's
 * confirmation and retries with its step id; a 403 START_BLOCKED shows the plugin's reason as written. A 403
 * NETWORK_RESTRICTED (the user's network changed since the controls were drawn) shows its translated message.
 * Every web start (start, takeover, QR link) goes through here; render `dialog` next to the start control.
 *
 * `onSuccess` and `onError` are hook-level mutation callbacks, so they still run when the caller unmounts
 * before the reply (the session-started event can swap the start control out first). Only the plugin
 * confirmation, the block notice and the per-call error handler need the caller mounted.
 */
export function useStartSessionWithConfirmation(resourceId: number, options: Options) {
  const toast = useToastMessage();
  const queryClient = useQueryClient();
  const refreshNetworkRestriction = useRefreshNetworkRestrictionOnError();
  const { t, tExists } = useTranslations({
    en: { api: API_ERROR_TRANSLATIONS_EN },
    de: { api: API_ERROR_TRANSLATIONS_DE },
  });
  // A refusal the caller does not hear about: the session it shows may be over, so the matching control is offered.
  const reloadActiveSession = useCallback(() => {
    void queryClient.invalidateQueries({ queryKey: UseResourceUsageGetActiveSessionKeyFn({ path: { resourceId } }) });
  }, [queryClient, resourceId]);
  const optionsRef = useRef(options);
  optionsRef.current = options;
  // Per-call error handler of the last start, kept for the confirmed retry (e.g. the missing-forms retry).
  const callErrorRef = useRef<StartErrorHandler | undefined>(undefined);
  useEffect(
    () => () => {
      callErrorRef.current = undefined;
    },
    [],
  );
  const { mutate, isPending } = useResourceUsageStartSession(undefined, {
    // Offline, fail at once: a paused request would lock the controls and start the session unannounced later on.
    networkMode: 'always',
    onSuccess: (_data, { body }) => optionsRef.current.onSuccess(body),
    onError: (error, { body }) => {
      // The controls were drawn for another network: say why, and ask again so they match.
      if (refreshNetworkRestriction(error)) {
        toast.apiError({ error: error as ApiError, t, tExists, baseTranslationKey: 'api' });
        reloadActiveSession();
        return;
      }
      if (!isPluginStartError(error)) {
        optionsRef.current.onError(error as ApiError, body, callErrorRef.current !== undefined);
      }
    },
  });
  const startRef = useRef<(requestBody: StartUsageSessionDto, onCallError?: StartErrorHandler) => Promise<void>>(
    async () => undefined,
  );
  const confirmation = useStartConfirmation<StartUsageSessionDto>(
    (requestBody) => void startRef.current(requestBody, callErrorRef.current),
  );
  const { handleStartError } = confirmation;

  /**
   * Resolves once the request is answered and the call's error handler is done; a plugin confirmation or block counts
   * as an answer. Never resolves when the caller is gone before the reply.
   */
  const start = useCallback(
    (requestBody: StartUsageSessionDto, onCallError?: StartErrorHandler) => {
      callErrorRef.current = onCallError;
      return new Promise<void>((resolve) => {
        mutate(
          { path: { resourceId }, body: requestBody },
          {
            onSuccess: () => resolve(),
            onError: (error) => {
              if (isNetworkRestrictedError(error)) return resolve();
              if (handleStartError(error, requestBody)) {
                optionsRef.current.onPluginNotice?.();
                return resolve();
              }
              const blocked = getStartBlockedReason(error);
              if (blocked) {
                toast.error({ title: blocked.title, description: blocked.body });
                // The page did not know about the block yet: show the notice now instead of with the next poll.
                void queryClient.invalidateQueries({ queryKey: [useResourceUsageStartBlockedKey] });
                reloadActiveSession();
                optionsRef.current.onPluginNotice?.();
                return resolve();
              }
              // The page's copy of the machine's duration settings is stale: reload it so the next start asks.
              if (getApiErrorCode(error as ApiError)?.startsWith('SESSION_DURATION_')) {
                void queryClient.invalidateQueries({
                  queryKey: UseGetOneResourceByIdKeyFn({ path: { id: resourceId } }),
                });
              }
              resolve(onCallError?.(error as ApiError, requestBody));
            },
          },
        );
      });
    },
    [handleStartError, mutate, queryClient, reloadActiveSession, resourceId, toast],
  );
  startRef.current = start;

  return { start, isPending, dialog: confirmation.dialog } as const;
}
