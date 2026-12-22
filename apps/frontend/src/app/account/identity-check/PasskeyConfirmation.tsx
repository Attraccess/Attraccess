import { useState } from 'react';
import { KeyRound } from 'lucide-react';
import { browserSupportsWebAuthn, startAuthentication } from '@simplewebauthn/browser';
import type { PublicKeyCredentialRequestOptionsJSON } from '@simplewebauthn/browser';
import { Button, useTranslations } from '@attraccess/plugins-frontend-ui';
import { type ApiError, getIdentityCheckPasskeyOptions } from '@attraccess/react-query-client';
import { useToastMessage } from '../../../components/toastProvider';
import API_ERROR_TRANSLATIONS_DE from '../../../global-translations/api-errors.de.json';
import API_ERROR_TRANSLATIONS_EN from '../../../global-translations/api-errors.en.json';
import { isPasskeyPromptDismissed } from '../../../utils/isPasskeyPromptDismissed';
import de from './de.json';
import en from './en.json';

interface PasskeyConfirmationProps {
  isConfirmed: boolean;
  /** Receives the answer of the passkey, to send with the change. */
  onConfirmed: (response: Record<string, unknown>) => void;
}

const focusOnMount = (element: HTMLElement | null) => element?.focus();

/** Asks the browser for one of the user's own passkeys. */
export function PasskeyConfirmation({ isConfirmed, onConfirmed }: Readonly<PasskeyConfirmationProps>) {
  const { t, tExists } = useTranslations({
    en: { ...en, apiErrors: { ...API_ERROR_TRANSLATIONS_EN, generic: { title: en.passkey.failed, description: '' } } },
    de: { ...de, apiErrors: { ...API_ERROR_TRANSLATIONS_DE, generic: { title: de.passkey.failed, description: '' } } },
  });
  const toast = useToastMessage();
  const [isPending, setIsPending] = useState(false);

  if (isConfirmed) {
    // Takes the focus of the button it replaces, so keyboard and screen reader users learn that they can go on.
    return (
      <p role="status" tabIndex={-1} ref={focusOnMount} className="text-sm">
        {t('passkey.confirmed')}
      </p>
    );
  }
  if (!browserSupportsWebAuthn()) return <p className="text-sm">{t('passkey.unsupported')}</p>;

  const confirm = async () => {
    setIsPending(true);
    try {
      const { data } = await getIdentityCheckPasskeyOptions({ throwOnError: true });
      const response = await startAuthentication({
        optionsJSON: data.options as unknown as PublicKeyCredentialRequestOptionsJSON,
      });
      onConfirmed(response as unknown as Record<string, unknown>);
    } catch (error) {
      if (isPasskeyPromptDismissed(error)) return;
      toast.apiError({ error: error as ApiError, t, tExists, baseTranslationKey: 'apiErrors' });
    } finally {
      setIsPending(false);
    }
  };

  return (
    <Button variant="secondary" onPress={confirm} isPending={isPending} data-cy="identity-check-passkey-button">
      <KeyRound size={16} />
      {t('passkey.button')}
    </Button>
  );
}
