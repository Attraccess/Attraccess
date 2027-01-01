import { useEffect, useRef } from 'react';
import { StatusAlert, useTranslations } from '@attraccess/plugins-frontend-ui';
import type { ApiError } from '@attraccess/react-query-client';
import API_ERROR_TRANSLATIONS_EN from '../../../global-translations/api-errors.en.json';
import API_ERROR_TRANSLATIONS_DE from '../../../global-translations/api-errors.de.json';
import { getApiErrorMessage } from '../../../utils/apiError';
import { getRetryAfterSeconds } from '../../../utils/retryAfterSeconds';
import en from './en.json';
import de from './de.json';

const WEBSITE_NOT_APPROVED = 'This website is not approved to make changes';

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
  } else if (getApiErrorMessage(error) === WEBSITE_NOT_APPROVED) {
    title = `api.${WEBSITE_NOT_APPROVED}.title`;
    description = `api.${WEBSITE_NOT_APPROVED}.description`;
  } else if (status >= 400 && status < 500) {
    description = 'problem.refused';
  }

  return (
    <div ref={alert}>
      <StatusAlert status="danger" role="alert" title={t(title)} data-cy="link-problem-alert">
        {t(description, { retryAfterSeconds })}
      </StatusAlert>
    </div>
  );
}
