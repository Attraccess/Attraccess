import { useState } from 'react';
import { KeyRound } from 'lucide-react';
import { browserSupportsWebAuthn, startAuthentication } from '@simplewebauthn/browser';
import type { PublicKeyCredentialRequestOptionsJSON } from '@simplewebauthn/browser';
import { Button, useTranslations } from '@attraccess/plugins-frontend-ui';
import { getIdentityCheckPasskeyOptions } from '@attraccess/react-query-client';
import { useToastMessage } from '../../../components/toastProvider';
import de from './de.json';
import en from './en.json';

interface PasskeyConfirmationProps {
  isConfirmed: boolean;
  /** Receives the answer of the passkey, to send with the change. */
  onConfirmed: (response: Record<string, unknown>) => void;
}

/** Asks the browser for one of the user's own passkeys. */
export function PasskeyConfirmation({ isConfirmed, onConfirmed }: Readonly<PasskeyConfirmationProps>) {
  const { t } = useTranslations({ en, de });
  const { showToast } = useToastMessage();
  const [isPending, setIsPending] = useState(false);

  if (isConfirmed) return <p className="text-sm">{t('passkey.confirmed')}</p>;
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
      // The browser throws when the user dismisses the system prompt - that is not worth a toast
      if (error instanceof Error && (error.name === 'NotAllowedError' || error.name === 'AbortError')) return;
      showToast({ title: t('passkey.failed'), type: 'error' });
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
