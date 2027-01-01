import { useEffect, useRef } from 'react';
import { Alert, AlertContent, AlertDescription, AlertTitle } from '@heroui/react';
import { useTranslations } from '@attraccess/plugins-frontend-ui';
import type { ApiError } from '@attraccess/react-query-client';
import API_ERROR_TRANSLATIONS_EN from '../../../global-translations/api-errors.en.json';
import API_ERROR_TRANSLATIONS_DE from '../../../global-translations/api-errors.de.json';
import { getRetryAfterSeconds } from '../../../utils/retryAfterSeconds';
import en from './en.json';
import de from './de.json';

/** Why a request failed although the link may still work: too many attempts, refused input, or no proper answer. */
export function LinkProblemAlert({ error }: Readonly<{ error: Error }>) {
  const { t } = useTranslations({
    en: { ...en, api: API_ERROR_TRANSLATIONS_EN },
    de: { ...de, api: API_ERROR_TRANSLATIONS_DE },
  });
  const alert = useRef<HTMLDivElement>(null);
  // Below a form on a phone it can appear out of sight.
  useEffect(() => {
    // Braces: browsers return a promise here, which React would take for the clean-up.
    alert.current?.scrollIntoView?.({ block: 'nearest' });
  }, [error]);

  const { status } = error as ApiError;
  const retryAfterSeconds = getRetryAfterSeconds(error);
  let title = 'problem.title';
  let description = 'problem.description';
  if (status === 429) {
    title = 'api.TooManyAuthAttempts.title';
    // A proxy in front answers without a waiting time.
    description = retryAfterSeconds ? 'api.TooManyAuthAttempts.description' : 'problem.tooMany';
  } else if (status === 400) {
    description = 'problem.refused';
  }

  return (
    <div ref={alert}>
      <Alert status="danger" role="alert" data-cy="link-problem-alert">
        <AlertContent>
          <AlertTitle>{t(title)}</AlertTitle>
          <AlertDescription>{t(description, { retryAfterSeconds })}</AlertDescription>
        </AlertContent>
      </Alert>
    </div>
  );
}
