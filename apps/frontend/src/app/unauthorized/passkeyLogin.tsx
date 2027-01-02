import { restoreAuthentication } from '../../utils/auth-session';
import { useCallback, useState } from 'react';
import { Alert, AlertContent, AlertDescription, AlertTitle } from '@heroui/react';
import { KeyRound } from 'lucide-react';
import { startAuthentication, browserSupportsWebAuthn } from '@simplewebauthn/browser';
import type { PublicKeyCredentialRequestOptionsJSON } from '@simplewebauthn/browser';
import { Button, useTranslations } from '@attraccess/plugins-frontend-ui';
import { useQueryClient } from '@tanstack/react-query';
import { ApiError, createSessionWithPasskey, getPasskeyAuthenticationOptions } from '@attraccess/react-query-client';
import API_ERROR_TRANSLATIONS_DE from '../../global-translations/api-errors.de.json';
import API_ERROR_TRANSLATIONS_EN from '../../global-translations/api-errors.en.json';
import { getTranslationKeyForApiError } from '../../utils/apiError';
import { isPasskeyPromptDismissed } from '../../utils/isPasskeyPromptDismissed';
import { formatRetryWait, getRetryAfterSeconds } from '../../utils/retryAfterSeconds';
import en from './passkeyLogin.en.json';
import de from './passkeyLogin.de.json';

export function PasskeyLogin() {
  // `api.generic` is the fallback the helper picks when the server message has no translation,
  // so pointing it at the passkey copy keeps browser/unknown failures on the passkey wording
  // while a known error like UserEmailNotVerifiedException explains itself. That one has its own wording: the
  // shared text points to a resend form "below", which only appears after a password sign-in attempt.
  const { t, tExists } = useTranslations({
    en: {
      ...en,
      api: { ...API_ERROR_TRANSLATIONS_EN, generic: en.error, UserEmailNotVerifiedException: en.emailNotVerified },
    },
    de: {
      ...de,
      api: { ...API_ERROR_TRANSLATIONS_DE, generic: de.error, UserEmailNotVerifiedException: de.emailNotVerified },
    },
  });
  const queryClient = useQueryClient();
  const [isPending, setIsPending] = useState(false);
  // As it was thrown: the text follows when the language is changed.
  const [failure, setFailure] = useState<unknown>(null);

  const signIn = useCallback(async () => {
    setIsPending(true);
    setFailure(null);

    try {
      const { options } = await getPasskeyAuthenticationOptions({ throwOnError: true }).then(({ data }) => data);
      const response = await startAuthentication({
        optionsJSON: options as unknown as PublicKeyCredentialRequestOptionsJSON,
      });

      await createSessionWithPasskey({
        body: { response: response as unknown as Record<string, unknown>, tokenLocation: 'cookie' },
        throwOnError: true,
      }).then(({ data }) => data);

      await restoreAuthentication(queryClient);
    } catch (caught) {
      if (isPasskeyPromptDismissed(caught)) return;
      setFailure(caught);
    } finally {
      setIsPending(false);
    }
  }, [queryClient]);

  if (!browserSupportsWebAuthn()) {
    return null;
  }

  const errorKey =
    failure &&
    getTranslationKeyForApiError({
      error: failure as ApiError,
      t,
      tExists,
      baseTranslationKey: 'api',
      fallbackKey: 'generic',
    }).key;

  return (
    <div className="space-y-3">
      <Button
        variant="secondary"
        className="w-full"
        onPress={signIn}
        isPending={isPending}
        isDisabled={isPending}
        data-cy="passkey-login-button"
      >
        <KeyRound />
        {isPending ? t('signingIn') : t('signInButton')}
      </Button>

      {errorKey && (
        <Alert status="danger" role="alert" data-cy="passkey-login-error-alert">
          <AlertContent>
            <AlertTitle>{t(`${errorKey}.title`)}</AlertTitle>
            <AlertDescription>
              {t(`${errorKey}.description`, {
                error: failure,
                wait: formatRetryWait(getRetryAfterSeconds(failure as ApiError)),
              })}
            </AlertDescription>
          </AlertContent>
        </Alert>
      )}
    </div>
  );
}
