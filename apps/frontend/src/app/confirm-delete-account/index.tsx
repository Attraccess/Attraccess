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
import { formatRetryWait } from '../../utils/retryAfterSeconds';
import API_ERROR_TRANSLATIONS_EN from '../../global-translations/api-errors.en.json';
import API_ERROR_TRANSLATIONS_DE from '../../global-translations/api-errors.de.json';

const NON_RETRYABLE_ERRORS = [
  'DeleteAccountTokenInvalidException',
  'DeleteAccountTokenExpiredException',
  'Cannot delete the last administrator',
];

// Rejects free text in the link's email parameter, which the confirm dialog displays.
const isPlausibleEmail = (value: string) => value.length <= 254 && /^[^\s@]+@[^\s@]+$/.test(value);

export function ConfirmDeleteAccount() {
  const query = useUrlQuery();
  const navigate = useNavigate();
  const [error, setError] = useState<{ message: TranslationMessage; retryable: boolean } | null>(null);
  const [isSuccess, setIsSuccess] = useState(false);
  const { t, tMessage, tExists, language } = useTranslations({
    en: { ...en, apiErrors: { ...API_ERROR_TRANSLATIONS_EN, ...en.apiErrors } },
    de: { ...de, apiErrors: { ...API_ERROR_TRANSLATIONS_DE, ...de.apiErrors } },
  });

  const token = useMemo(() => query.get('token'), [query]);
  const email = useMemo(() => query.get('email'), [query]);

  const queryClient = useQueryClient();
  // `isPending` reaches the render only after react-query notifies, so a fast double press needs this guard.
  const isSending = useRef(false);

  const confirmDelete = useConfirmDeleteAccount(undefined, {
    retry: false,
    onSettled: () => {
      isSending.current = false;
    },
    onSuccess: () => {
      setIsSuccess(true);
      setError(null);
      queryClient.invalidateQueries({
        queryKey: [useGetCurrentKey],
      });
    },
    onError: (apiError) => {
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

  if (!token || !email || !isPlausibleEmail(email)) {
    return (
      <StatusDialog
        isOpen
        status="error"
        title={t('error.title')}
        closeLabel={t('error.backToLogin')}
        onClose={goToLogin}
        data-cy="confirm-delete-account-invalid-dialog"
      >
        {t('apiErrors.invalidLink')}
      </StatusDialog>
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
        closeLabel={t('error.backToLogin')}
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
