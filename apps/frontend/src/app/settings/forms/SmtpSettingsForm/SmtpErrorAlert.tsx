import { StatusAlert, useTranslations } from '@attraccess/plugins-frontend-ui';
import { isSmtpFailureCode, SmtpFailureCode } from '@attraccess/application-models';
import type { ApiError } from '@attraccess/react-query-client';
import { ApiErrorAlert } from '../../../../components/ApiErrorAlert';
import { getApiErrorCode } from '../../../../utils/apiError';
import { getRetryAfterSeconds } from '../../../../utils/retryAfterSeconds';
import en from './en.json';
import de from './de.json';

interface SmtpErrorAlertProps {
  error: unknown;
  /** The failed mail went to the From address, not to a recipient the person entered. */
  isSentToSender?: boolean;
}

/** Says in plain words why the mail server could not be used, and what to check. For a live region. */
export function SmtpErrorAlert({ error, isSentToSender = false }: Readonly<SmtpErrorAlertProps>) {
  const { t } = useTranslations({ en, de });
  const apiError = error as ApiError;
  const code = getApiErrorCode(apiError);

  if (apiError.status === 429) {
    const minutes = Math.max(1, Math.ceil(Number(getRetryAfterSeconds(apiError)) / 60));
    return (
      <StatusAlert status="warning" title={t('failure.tooMany.title')}>
        {t('failure.tooMany.description', { minutes })}
      </StatusAlert>
    );
  }
  if (!isSmtpFailureCode(code)) return <ApiErrorAlert error={error} isInLiveRegion />;

  const reason = code === SmtpFailureCode.RecipientRefused && isSentToSender ? SmtpFailureCode.SenderRefused : code;
  return (
    <StatusAlert status="danger" title={t(`failure.${reason}.title`)}>
      {t(`failure.${reason}.description`)}
    </StatusAlert>
  );
}
