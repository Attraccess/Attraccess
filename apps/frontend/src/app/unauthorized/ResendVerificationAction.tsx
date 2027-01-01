import { Alert, AlertContent, AlertDescription, AlertTitle } from '@heroui/react';
import { Button, useTranslations } from '@attraccess/plugins-frontend-ui';
import { useResendVerificationEmail, useResendVerificationEmailByCredentials } from '@attraccess/react-query-client';
import API_ERROR_TRANSLATIONS_DE from '../../global-translations/api-errors.de.json';
import API_ERROR_TRANSLATIONS_EN from '../../global-translations/api-errors.en.json';
import { useRef, useState } from 'react';
import { toApiErrorNotice } from './apiErrorNotice';
import en from './resendVerificationAction.en.json';
import de from './resendVerificationAction.de.json';

type ResendVerificationActionProps = Readonly<{ labelKey: 'button' | 'confirmationButton' }> &
  (
    | Readonly<{
        /** The known address of the account. */
        email: string;
        credentials?: never;
      }>
    | Readonly<{
        email?: never;
        /** For an address that is not known: they prove the account, and the mail goes to its stored address. */
        credentials: { identifier: string; password: string };
      }>
  );

/** One click sends the activation link again. */
export function ResendVerificationAction({ email, credentials, labelKey }: ResendVerificationActionProps) {
  const { t, tExists } = useTranslations({
    en: { ...en, api: API_ERROR_TRANSLATIONS_EN },
    de: { ...de, api: API_ERROR_TRANSLATIONS_DE },
  });
  const [isSent, setIsSent] = useState(false);
  // As the server sent it: the text follows when the language is changed.
  const [failure, setFailure] = useState<unknown>(null);
  const error = failure ? toApiErrorNotice(failure, t, tExists) : null;
  // `isPending` only changes with the next render; a second press before that must not send another mail.
  const isSending = useRef(false);

  const callbacks = {
    onSuccess: () => {
      setFailure(null);
      setIsSent(true);
    },
    onError: (mutationError: unknown) => {
      setIsSent(false);
      setFailure(mutationError);
    },
    onSettled: () => {
      isSending.current = false;
    },
  };
  const byEmail = useResendVerificationEmail(undefined, callbacks);
  const byCredentials = useResendVerificationEmailByCredentials(undefined, callbacks);
  const isPending = byEmail.isPending || byCredentials.isPending;

  const send = () => {
    if (isSending.current) return;
    isSending.current = true;
    setIsSent(false);
    if (credentials) byCredentials.mutate({ body: credentials });
    else byEmail.mutate({ body: { email } });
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
        // Pending, not disabled: a disabled button would drop the keyboard focus.
        isPending={isPending}
        data-testid="resend-verification-button"
      >
        {t(labelKey)}
      </Button>
    </div>
  );
}
