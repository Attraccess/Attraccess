import { Alert, AlertContent, AlertDescription, AlertTitle } from '@heroui/react';
import { AlertStatusIcon, useTranslations } from '@attraccess/plugins-frontend-ui';
import type { StartReadiness } from '../../hooks/useStartReadiness';
import de from './de.json';
import en from './en.json';

/** Why the start button is disabled. Without reasons (not a manager) the text stays generic. */
export function StartReadinessNotice({ readiness }: Readonly<{ readiness: StartReadiness }>) {
  const { t } = useTranslations({ en, de });
  return (
    <Alert status="danger" data-cy="start-readiness-notice">
      <AlertStatusIcon status="danger" />
      <AlertContent>
        <AlertTitle>{t('title')}</AlertTitle>
        {readiness.reasons.length === 0 && <AlertDescription>{t('generic')}</AlertDescription>}
        {readiness.reasons.map((reason) => (
          <AlertDescription key={`${reason.code}-${reason.meterId ?? ''}`}>
            {reason.code === 'METER_NOT_CONFIGURED'
              ? t('METER_NOT_CONFIGURED', { name: reason.meterName ?? '' })
              : t('other', { code: reason.code })}
          </AlertDescription>
        ))}
      </AlertContent>
    </Alert>
  );
}
