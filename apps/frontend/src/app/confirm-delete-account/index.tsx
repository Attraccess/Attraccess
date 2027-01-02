import { useMemo, useRef, useState } from 'react';
import { StatusDialog, TranslationMessage, useTranslations, useUrlQuery } from '@attraccess/plugins-frontend-ui';
import { useNavigate } from 'react-router-dom';
import en from './en.json';
import de from './de.json';
import {
  useConfirmDeleteAccount,
  useGetCurrentKey,
  UseGetCurrentKeyFn,
  ApiError,
} from '@attraccess/react-query-client';
import { useQueryClient } from '@tanstack/react-query';
import { getTranslationKeyForApiError } from '../../utils/apiError';
import { isValidEmail } from '../../utils/email';
import { formatRetryWait } from '../../utils/retryAfterSeconds';
import { useAuth } from '../../hooks/useAuth';
import { UnauthorizedLayout } from '../unauthorized/unauthorized-layout/layout';
import { DeadLinkNotice } from '../unauthorized/link-page/DeadLinkNotice';
import { isDeadLinkError } from '../unauthorized/link-page/linkError';
import API_ERROR_TRANSLATIONS_EN from '../../global-translations/api-errors.en.json';
import API_ERROR_TRANSLATIONS_DE from '../../global-translations/api-errors.de.json';

const NON_RETRYABLE_ERRORS = ['Cannot delete the last administrator'];

// Rejects free text in the link's email parameter, which the confirm dialog displays, and a cut-off address.
const isPlausibleEmail = (value: string) => value.length <= 254 && isValidEmail(value);

export function ConfirmDeleteAccount() {
  const query = useUrlQuery();
  const navigate = useNavigate();
  const [error, setError] = useState<{ message: TranslationMessage; retryable: boolean } | null>(null);
  const [isSuccess, setIsSuccess] = useState(false);
  const [isDeadLink, setIsDeadLink] = useState(false);
  const { isAuthenticated } = useAuth();
  const { t, tMessage, tExists, language } = useTranslations({
    en: { ...en, apiErrors: { ...API_ERROR_TRANSLATIONS_EN, ...en.apiErrors } },
    de: { ...de, apiErrors: { ...API_ERROR_TRANSLATIONS_DE, ...de.apiErrors } },
  });

  const token = useMemo(() => query.get('token'), [query]);
  const email = useMemo(() => query.get('email'), [query]);

  const queryClient = useQueryClient();
  // `isPending` reaches the render only after react-query notifies, so a fast double press needs this guard.
  const isSending = useRef(false);
  // A request without a proper answer may have deleted the account: trying again then ends in success.
  const mayHaveDeleted = useRef(false);

  const confirmDelete = useConfirmDeleteAccount(undefined, {
    retry: false,
    // Offline it has to fail and say so, not wait and delete later.
    networkMode: 'always',
    onSettled: () => {
      isSending.current = false;
    },
    onSuccess: ({ alreadyDeleted }) => {
      // The server accepts a link a second time; on a fresh visit that link is used up.
      if (alreadyDeleted && !mayHaveDeleted.current) {
        setIsDeadLink(true);
      } else {
        setIsSuccess(true);
      }
      setError(null);
      queryClient.invalidateQueries({
        queryKey: [useGetCurrentKey],
      });
    },
    onError: (apiError) => {
      if (isDeadLinkError(apiError as Error)) {
        setIsDeadLink(true);
        return;
      }
      const { status } = apiError as ApiError;
      if (!status || status >= 500) mayHaveDeleted.current = true;
      const { key, errorMessage } = getTranslationKeyForApiError({
        error: apiError as ApiError,
        t,
        tExists,
        baseTranslationKey: 'apiErrors',
        fallbackKey: 'unexpectedError',
      });
      // Some API errors translate to `{ title, description }`; the dialog has its own title.
      const messageKey = tExists(key) ? key : `${key}.description`;
      const { retryAfterSeconds } = ((apiError as ApiError).body ?? {}) as { retryAfterSeconds?: number };
      setError({
        message: { key: messageKey, data: { error: errorMessage, retryAfterSeconds } },
        retryable: !NON_RETRYABLE_ERRORS.includes(errorMessage),
      });
    },
  });

  const goToLogin = () => navigate('/');

  const leaveDeletedAccount = () => {
    // A failed refetch keeps the deleted user cached; reset it unless another signed-in user was confirmed.
    const currentUser = queryClient.getQueryState(UseGetCurrentKeyFn());
    if (currentUser?.status !== 'success' || currentUser.fetchStatus !== 'idle') {
      queryClient.resetQueries({ queryKey: [useGetCurrentKey] });
    }
    goToLogin();
  };

  const confirm = () => {
    if (!token || !email || confirmDelete.isPending || isSending.current) {
      return;
    }
    isSending.current = true;
    confirmDelete.mutate({ body: { token, email } });
  };

  if (!token || !email || !isPlausibleEmail(email) || isDeadLink) {
    // This page has no layout of its own route; the other pages behind email links get theirs there.
    return (
      <UnauthorizedLayout>
        <DeadLinkNotice
          advice={t('deadLink.advice')}
          primaryAction={isAuthenticated ? { label: t('deadLink.account'), to: '/account' } : undefined}
        />
      </UnauthorizedLayout>
    );
  }

  if (isSuccess) {
    return (
      <StatusDialog
        isOpen
        status="success"
        title={t('success.title')}
        closeLabel={t('success.backToLogin')}
        onClose={leaveDeletedAccount}
        data-cy="confirm-delete-account-success-dialog"
      >
        {t('success.message')}
      </StatusDialog>
    );
  }

  if (error) {
    return (
      <StatusDialog
        isOpen
        status="error"
        title={t('error.title')}
        closeLabel={t(isAuthenticated ? 'error.openApp' : 'error.backToLogin')}
        onClose={goToLogin}
        action={
          error.retryable
            ? {
                label: t('error.tryAgain'),
                onPress: confirm,
                isPending: confirmDelete.isPending,
                'data-cy': 'confirm-delete-account-retry-button',
              }
            : undefined
        }
        data-cy="confirm-delete-account-error-dialog"
      >
        {/* The waiting time is worded on each render, so it follows a language switch like the rest. */}
        {tMessage({
          ...error.message,
          data: { ...error.message.data, wait: formatRetryWait(error.message.data?.retryAfterSeconds, language) },
        })}
      </StatusDialog>
    );
  }

  return (
    <StatusDialog
      isOpen
      status="error"
      title={t('confirm.title')}
      closeLabel={t('confirm.cancel')}
      onClose={goToLogin}
      action={{
        label: t('confirm.action'),
        onPress: confirm,
        isPending: confirmDelete.isPending,
        'data-cy': 'confirm-delete-account-confirm-button',
      }}
      data-cy="confirm-delete-account-dialog"
    >
      {t('confirm.description', { email })}
    </StatusDialog>
  );
}
