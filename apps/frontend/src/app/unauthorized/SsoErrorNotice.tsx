import { useState, useEffect } from 'react';
import { useSearchParams } from 'react-router-dom';
import { Alert, AlertContent, AlertDescription, AlertTitle } from '@heroui/react';
import { useTranslations } from '@attraccess/plugins-frontend-ui';
import API_ERROR_TRANSLATIONS_DE from '../../global-translations/api-errors.de.json';
import API_ERROR_TRANSLATIONS_EN from '../../global-translations/api-errors.en.json';

/** The `ssoError` values the API sends back after a refused SSO sign-in; anything else in the URL is ignored. */
const SSO_ERRORS = new Set(['UserDisabledException']);

/**
 * The sign-in page after a refused SSO sign-in: shows the translated reason from the `ssoError` query parameter,
 * then removes the parameter so a reload or a shared link does not show it again.
 */
export function SsoErrorNotice() {
  const { t } = useTranslations({ en: { api: API_ERROR_TRANSLATIONS_EN }, de: { api: API_ERROR_TRANSLATIONS_DE } });
  const [searchParams, setSearchParams] = useSearchParams();
  const fromUrl = searchParams.get('ssoError');
  const [ssoError] = useState(() => (fromUrl && SSO_ERRORS.has(fromUrl) ? fromUrl : null));

  useEffect(() => {
    if (fromUrl === null) return;
    setSearchParams(
      (params) => {
        params.delete('ssoError');
        return params;
      },
      { replace: true },
    );
  }, [fromUrl, setSearchParams]);

  if (!ssoError) return null;

  return (
    <Alert status="danger" data-cy="sso-login-error-alert">
      <AlertContent>
        <div role="alert">
          <AlertTitle>{t(`api.${ssoError}.title`)}</AlertTitle>
          <AlertDescription>{t(`api.${ssoError}.description`)}</AlertDescription>
        </div>
      </AlertContent>
    </Alert>
  );
}
