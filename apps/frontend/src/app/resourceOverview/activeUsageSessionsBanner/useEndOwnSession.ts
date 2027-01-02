import { useCallback } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { useTranslations } from '@attraccess/plugins-frontend-ui';
import {
  ApiError,
  UseResourceUsageGetActiveSessionKeyFn,
  resourceUsageGetActiveSession,
} from '@attraccess/react-query-client';
import { useToastMessage } from '../../../components/toastProvider';
import { useAuth } from '../../../hooks/useAuth';
import { useDeviceFailureText } from '../../resources/usage/deviceFailure/useDeviceFailureText';
import { useEndSession } from '../../resources/usage/endSession/useEndSession';
import { getTranslationKeyForApiError } from '../../../utils/apiError';
import en from './translations/en.json';
import de from './translations/de.json';
import API_ERROR_TRANSLATIONS_DE from '../../../global-translations/api-errors.de.json';
import API_ERROR_TRANSLATIONS_EN from '../../../global-translations/api-errors.en.json';

interface Options {
  /** The session at the resource is over, also after a later try from the dialog. */
  onEnded?: (resourceId: number) => void;
  /** Reports the end of a session whose device did its part; anything else the dialog's hook says itself. */
  onSuccess?: () => void;
}

/**
 * Ends the signed-in user's own session at a resource, by its id: on a shared machine the resource may hold several
 * sessions. When none of the user's sessions is left there (it ended meanwhile), there is nothing to end.
 *
 * `endOwnSession` returns the ended session, if there was one, and rejects when the session was not ended, for the caller to report. If a device is why, `dialog`
 * (render it once) opens too, and reports what becomes of the tries made there.
 */
export function useEndOwnSession({ onEnded, onSuccess }: Options = {}) {
  const queryClient = useQueryClient();
  const { user } = useAuth();
  const toast = useToastMessage();
  const errorMessage = useEndSessionErrorMessage();
  const invalidateActiveSession = useCallback(
    (resourceId: number) =>
      queryClient.invalidateQueries({
        queryKey: UseResourceUsageGetActiveSessionKeyFn({ path: { resourceId } }),
      }),
    [queryClient],
  );
  const { endAsync, dialog } = useEndSession({
    onEnded: (_ended, { resourceId }) => {
      void invalidateActiveSession(resourceId);
      onEnded?.(resourceId);
    },
    onSuccess,
    onError: (error, isRetry) => {
      if (isRetry) toast.error(errorMessage(error));
    },
  });

  const endOwnSession = useCallback(
    async (resourceId: number, resourceName?: string) => {
      if (!user) throw new Error('Not signed in');
      const active = await resourceUsageGetActiveSession({ path: { resourceId }, throwOnError: true }).then(
        ({ data }) => data,
      );
      const ownSession = active.usages.find((usage) => usage.userId === user.id);
      if (ownSession) {
        return await endAsync({ resourceId, resourceName, body: { usageId: ownSession.id } });
      }
      await invalidateActiveSession(resourceId);
      onSuccess?.();
      return undefined;
    },
    [user, endAsync, invalidateActiveSession, onSuccess],
  );

  return { endOwnSession, dialog };
}

/** The translated title and description for an error from useEndOwnSession. */
export function useEndSessionErrorMessage() {
  const { t, tExists } = useTranslations({
    en: { api: { ...API_ERROR_TRANSLATIONS_EN, ...en.apiErrors } },
    de: { api: { ...API_ERROR_TRANSLATIONS_DE, ...de.apiErrors } },
  });

  const { describeError } = useDeviceFailureText();

  return useCallback(
    (error: unknown) => {
      const deviceFailure = describeError(error, 'end');
      if (deviceFailure) return deviceFailure;
      const { key, errorMessage } = getTranslationKeyForApiError({
        baseTranslationKey: 'api',
        error: error as ApiError,
        t,
        tExists,
      });
      return { title: t(`${key}.title`), description: t(`${key}.description`, { error: errorMessage }) };
    },
    [describeError, t, tExists],
  );
}
