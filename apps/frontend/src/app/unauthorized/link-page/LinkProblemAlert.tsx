import { Alert, AlertContent, AlertDescription, AlertTitle } from '@heroui/react';
import { useTranslations } from '@attraccess/plugins-frontend-ui';
import type { ApiError } from '@attraccess/react-query-client';
import API_ERROR_TRANSLATIONS_EN from '../../../global-translations/api-errors.en.json';
import API_ERROR_TRANSLATIONS_DE from '../../../global-translations/api-errors.de.json';
import { getRetryAfterSeconds } from '../../../utils/retryAfterSeconds';
import en from './en.json';
import de from './de.json';

/** Why a request failed although the link may still work: too many attempts, or the server did not answer. */
export function LinkProblemAlert({ error }: Readonly<{ error: Error }>) {
  const { t } = useTranslations({
    en: { ...en, api: API_ERROR_TRANSLATIONS_EN },
    de: { ...de, api: API_ERROR_TRANSLATIONS_DE },
  });
  const key = (error as ApiError).status === 429 ? 'api.TooManyAuthAttempts' : 'problem';

  return (
    <Alert status="danger" role="alert" data-cy="link-problem-alert">
      <AlertContent>
        <AlertTitle>{t(`${key}.title`)}</AlertTitle>
        <AlertDescription>
          {t(`${key}.description`, { retryAfterSeconds: getRetryAfterSeconds(error) })}
        </AlertDescription>
      </AlertContent>
    </Alert>
  );
}
