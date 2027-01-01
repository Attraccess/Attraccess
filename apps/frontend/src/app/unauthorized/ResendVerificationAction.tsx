import { Alert, AlertContent, AlertDescription, AlertTitle } from '@heroui/react';
import { Button, useTranslations } from '@attraccess/plugins-frontend-ui';
import { useResendVerificationEmail, useResendVerificationEmailByCredentials } from '@attraccess/react-query-client';
import API_ERROR_TRANSLATIONS_DE from '../../global-translations/api-errors.de.json';
import API_ERROR_TRANSLATIONS_EN from '../../global-translations/api-errors.en.json';
import { useState } from 'react';
import { ApiErrorNotice, toApiErrorNotice } from './apiErrorNotice';
import en from './resendVerificationAction.en.json';
import de from './resendVerificationAction.de.json';

interface ResendVerificationActionProps {
  /** The known address of the account. */
  email?: string;
  /** Used when the address is not known: they prove the account, and the mail goes to its stored address. */
  credentials?: { identifier: string; password: string };
  labelKey: 'button' | 'confirmationButton';
}

/** One click sends the activation link again. */
export function ResendVerificationAction({ email, credentials, labelKey }: Readonly<ResendVerificationActionProps>) {
  const { t, tExists } = useTranslations({
    en: { ...en, api: API_ERROR_TRANSLATIONS_EN },
    de: { ...de, api: API_ERROR_TRANSLATIONS_DE },
  });
  const [isSent, setIsSent] = useState(false);
  const [error, setError] = useState<ApiErrorNotice | null>(null);

  const callbacks = {
    onSuccess: () => {
      setError(null);
      setIsSent(true);
    },
    onError: (mutationError: unknown) => {
      setIsSent(false);
      setError(toApiErrorNotice(mutationError, t, tExists));
    },
  };
  const byEmail = useResendVerificationEmail(undefined, callbacks);
  const byCredentials = useResendVerificationEmailByCredentials(undefined, callbacks);
  const isPending = byEmail.isPending || byCredentials.isPending;

  const send = () => {
    if (isPending) return;
    setIsSent(false);
    if (email) byEmail.mutate({ body: { email } });
    else if (credentials) byCredentials.mutate({ body: credentials });
  };

  return (
    <div className="w-full space-y-2" data-testid="resend-verification-section">
      {error && (
        <Alert status="danger" role="alert" data-testid="resend-error-alert">
          <AlertContent>
            <AlertTitle>{error.title}</AlertTitle>
            <AlertDescription>{error.description}</AlertDescription>
          </AlertContent>
        </Alert>
      )}
      {isSent && (
        <Alert status="success" role="status" data-testid="resend-success-alert">
          <AlertContent>
            {/* Inside the red login error its title color would win. */}
            <AlertTitle className="text-success-soft-foreground">{t('successTitle')}</AlertTitle>
            <AlertDescription>
              {email ? t('successMessageKnownAddress', { email }) : t('successMessageAccountAddress')}
            </AlertDescription>
          </AlertContent>
        </Alert>
      )}
      <Button
        variant="secondary"
        className="w-full"
        onPress={send}
        isPending={isPending}
        isDisabled={isPending}
        data-testid="resend-verification-button"
      >
        {t(labelKey)}
      </Button>
    </div>
  );
}
