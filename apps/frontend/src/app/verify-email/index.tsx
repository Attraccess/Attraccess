import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { isValidEmail } from '../../utils/email';
import { Button, useUrlQuery } from '@attraccess/plugins-frontend-ui';
import { useNavigate } from 'react-router-dom';
import { Loading } from '../loading';
import { Alert, AlertContent, AlertDescription, AlertTitle, Card, Input, Label, TextField } from '@heroui/react';
import { useTranslations } from '@attraccess/plugins-frontend-ui';
import en from './en.json';
import de from './de.json';
import { useVerifyEmail, useResendVerificationEmail, useGetCurrentKey, ApiError } from '@attraccess/react-query-client';
import { useQueryClient } from '@tanstack/react-query';
import { getTranslationKeyForApiError } from '../../utils/apiError';
import { formatRetryWait, getRetryAfterSeconds } from '../../utils/retryAfterSeconds';

export function VerifyEmail() {
  const query = useUrlQuery();
  const navigate = useNavigate();
  const [error, setError] = useState<string | null>(null);
  const [isSuccess, setIsSuccess] = useState(false);
  const [resendEmail, setResendEmail] = useState('');
  const [resendError, setResendError] = useState<string | null>(null);
  const [resendSuccess, setResendSuccess] = useState(false);
  const { t, tExists } = useTranslations({ en, de });

  const token = useMemo(() => query.get('token'), [query]);
  const email = useMemo(() => query.get('email'), [query]);

  const queryClient = useQueryClient();
  const didSendRequest = useRef(false);

  const verifyEmail = useVerifyEmail(undefined, {
    onSuccess: () => {
      setIsSuccess(true);
      setError(null);
      queryClient.invalidateQueries({
        queryKey: [useGetCurrentKey],
      });
    },
    onError: (error) => {
      const { key, errorMessage } = getTranslationKeyForApiError({
        error: error as ApiError,
        t,
        tExists,
        baseTranslationKey: 'apiErrors',
        fallbackKey: 'unexpectedError',
      });
      const translation = t(key, {
        error: errorMessage,
        wait: formatRetryWait(getRetryAfterSeconds(error as ApiError)),
      });
      setError(translation);
    },
  });

  const resendVerification = useResendVerificationEmail(undefined, {
    onSuccess: () => {
      setResendError(null);
      setResendSuccess(true);
    },
    onError: (error) => {
      const { key, errorMessage } = getTranslationKeyForApiError({
        error: error as ApiError,
        t,
        tExists,
        baseTranslationKey: 'apiErrors',
        fallbackKey: 'unexpectedError',
      });
      const translation = t(key, {
        error: errorMessage,
        wait: formatRetryWait(getRetryAfterSeconds(error as ApiError)),
      });
      setResendError(translation);
    },
  });

  const activateEmail = useCallback(() => {
    if (didSendRequest.current) {
      return;
    }

    if (!token || !email) {
      setError(t('apiErrors.invalidLink'));
      didSendRequest.current = true;
      return;
    }

    didSendRequest.current = true;
    verifyEmail.mutate({ body: { token, email } });
  }, [token, email, t, verifyEmail]);

  useEffect(() => {
    if (email) setResendEmail(email);
  }, [email]);

  useEffect(() => {
    if (token && email) {
      // StrictMode replays effects before mutation observers resubscribe. Defer
      // the initial request so the discarded effect cannot leave a stale pending state.
      let cancelled = false;
      queueMicrotask(() => {
        if (!cancelled) activateEmail();
      });
      return () => {
        cancelled = true;
      };
    } else {
      setError(t('apiErrors.invalidLink'));
    }
  }, [activateEmail, token, email, t]);

  if (isSuccess) {
    return (
      <Card className="max-w-md w-full" data-cy="verify-email-success-card">
        <Card.Header className="text-center">
          <h2 className="text-3xl font-bold">{t('success.title')}</h2>
        </Card.Header>
        <Card.Content>
          <p className="text-sm text-gray-600 dark:text-gray-400 text-center">{t('success.message')}</p>
        </Card.Content>
        <Card.Footer>
          <Button
            variant="primary"
            className="w-full"
            onPress={() => navigate('/')}
            data-cy="verify-email-success-login-button"
          >
            {t('success.goToLogin')}
          </Button>
        </Card.Footer>
      </Card>
    );
  }

  if (error) {
    return (
      <div className="max-w-md w-full flex flex-col gap-4" data-cy="verify-email-error-card">
        <h2 className="text-3xl font-bold text-center">{t('error.title')}</h2>

        <Alert status="danger" data-cy="verify-email-error-alert">
          <AlertContent>
            <AlertTitle>{t('error.errorTitle')}</AlertTitle>
            <AlertDescription>{error}</AlertDescription>
          </AlertContent>
        </Alert>

        {resendSuccess ? (
          <Alert status="success" role="status" data-testid="resend-success-alert">
            <AlertContent>
              <AlertTitle>{t('resend.successTitle')}</AlertTitle>
              <AlertDescription>{t('resend.successMessage')}</AlertDescription>
            </AlertContent>
          </Alert>
        ) : (
          <div className="space-y-2">
            <p className="text-sm text-gray-600 dark:text-gray-400">{t('resend.prompt')}</p>
            <TextField
              value={resendEmail}
              onChange={(value) => {
                setResendEmail(value);
                setResendError(null);
              }}
            >
              <Label>{t('resend.emailLabel')}</Label>
              <Input type="email" data-testid="resend-email-input" />
            </TextField>
            {resendError && (
              <Alert status="danger" role="alert" data-testid="resend-error-alert">
                <AlertContent>
                  <AlertTitle>{t('error.errorTitle')}</AlertTitle>
                  <AlertDescription>{resendError}</AlertDescription>
                </AlertContent>
              </Alert>
            )}
            <Button
              variant="secondary"
              className="w-full"
              onPress={() => {
                const trimmed = resendEmail.trim();
                if (!isValidEmail(trimmed)) {
                  return;
                }
                setResendError(null);
                resendVerification.mutate({ body: { email: trimmed } });
              }}
              isPending={resendVerification.isPending}
              isDisabled={!isValidEmail(resendEmail.trim()) || resendVerification.isPending}
              data-testid="resend-verification-button"
            >
              {t('resend.button')}
            </Button>
          </div>
        )}

        <div className="flex flex-col gap-2">
          {token && email && (
            <Button
              variant="primary"
              className="w-full"
              onPress={() => {
                didSendRequest.current = false;
                activateEmail();
              }}
              isPending={verifyEmail.isPending}
              isDisabled={verifyEmail.isPending}
              data-cy="verify-email-error-try-again-button"
            >
              {t('error.tryAgain')}
            </Button>
          )}
          <Button
            variant="outline"
            className="w-full"
            onPress={() => navigate('/')}
            data-cy="verify-email-error-back-to-login-button"
          >
            {t('error.backToLogin')}
          </Button>
        </div>
      </div>
    );
  }

  return <Loading />;
}
