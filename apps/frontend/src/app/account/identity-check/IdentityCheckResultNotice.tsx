import { useEffect, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { Alert, AlertContent, AlertDescription, AlertTitle, CloseButton } from '@heroui/react';
import { useTranslations } from '@attraccess/plugins-frontend-ui';
import API_ERROR_TRANSLATIONS_DE from '../../../global-translations/api-errors.de.json';
import API_ERROR_TRANSLATIONS_EN from '../../../global-translations/api-errors.en.json';
import de from './de.json';
import en from './en.json';

/** The `identityCheck` values the API sends back; anything else in the URL is ignored. */
const RESULT_TRANSLATIONS = new Map([
  ['confirmed', 'ssoReturned'],
  ['SsoConfirmationMismatch', 'api.SsoConfirmationMismatch'],
  ['SsoConfirmationFailed', 'api.SsoConfirmationFailed'],
]);

/**
 * The account page after signing in at the provider again: says how it went, then removes the `identityCheck` query
 * parameter so a reload does not show it again. The parameter is only information; the server holds the confirmation.
 */
export function IdentityCheckResultNotice() {
  const { t } = useTranslations({
    en: { ...en, api: API_ERROR_TRANSLATIONS_EN },
    de: { ...de, api: API_ERROR_TRANSLATIONS_DE },
  });
  const [searchParams, setSearchParams] = useSearchParams();
  const fromUrl = searchParams.get('identityCheck');
  const [result, setResult] = useState(fromUrl);

  useEffect(() => {
    if (fromUrl === null) return;
    setSearchParams(
      (params) => {
        params.delete('identityCheck');
        return params;
      },
      { replace: true },
    );
  }, [fromUrl, setSearchParams]);

  const translation = result === null ? undefined : RESULT_TRANSLATIONS.get(result);
  if (!translation) return null;

  return (
    <Alert
      status={result === 'confirmed' ? 'success' : 'danger'}
      className="mx-auto mb-6 w-full max-w-3xl"
      data-cy="identity-check-result"
    >
      <AlertContent>
        <div role="alert">
          <AlertTitle>{t(`${translation}.title`)}</AlertTitle>
          <AlertDescription>{t(`${translation}.description`)}</AlertDescription>
        </div>
      </AlertContent>
      <CloseButton aria-label={t('dismiss')} onPress={() => setResult(null)} />
    </Alert>
  );
}
