import { Chip } from '@heroui/react';
import { useDateTimeFormatter, useTranslations } from '@attraccess/plugins-frontend-ui';
import { LicenseKeyDto } from '@attraccess/react-query-client';
import { licenseReasonText } from './licenseKeyText';
import en from './en.json';
import de from './de.json';

/** Whether a key is valid, why not, and when it expires. */
export function LicenseKeyStatus({ licenseKey }: Readonly<{ licenseKey: LicenseKeyDto }>) {
  const { t, tExists } = useTranslations({ en, de });
  // Keys end on a calendar day at 23:59:59 UTC (a contract end), so the day is that UTC day in every time zone.
  const formatDate = useDateTimeFormatter({ showTime: false, timeZone: 'UTC' });
  const { valid, reason, expiresAt } = licenseKey;
  const isPast = !!expiresAt && new Date(expiresAt) < new Date();
  // "Expired on <date>" already says why.
  const showReason = !valid && !(isPast && reason === 'Expired');

  return (
    <div className="flex flex-col items-start gap-1 sm:min-w-24">
      <Chip size="sm" color={valid ? 'success' : 'danger'} variant="soft">
        {t(valid ? 'status.valid' : 'status.invalid')}
      </Chip>
      {showReason && <span className="text-xs">{licenseReasonText(t, tExists, reason)}</span>}
      {expiresAt && (
        <span className="text-xs text-muted">
          {t(isPast ? 'status.expired' : 'status.expires', { date: formatDate(expiresAt) })}
        </span>
      )}
    </div>
  );
}
