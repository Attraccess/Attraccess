import { useDateTimeFormatter, useTranslations } from '@attraccess/plugins-frontend-ui';
import { AuditEntryDto } from '@attraccess/react-query-client';
import { CameraIcon } from 'lucide-react';
import { hasPhotos, lateHappenedAt } from '../audit-log-model';
import en from '../en.json';
import de from '../de.json';

/** What the list says about an entry of a device: that it has photos, and when it happened if it arrived late. */
export function AuditEntrySigns({ entry }: Readonly<{ entry: AuditEntryDto }>) {
  const { t } = useTranslations({ en, de });
  const formatDateTime = useDateTimeFormatter({ showSeconds: true });
  const lateSince = lateHappenedAt(entry);
  return (
    <>
      {hasPhotos(entry) && (
        <p className="flex items-center gap-1 text-xs text-muted">
          <CameraIcon className="size-4" aria-hidden="true" />
          {t('photos.sign')}
        </p>
      )}
      {lateSince && <p className="text-xs text-muted">{t('arrivedLate', { time: formatDateTime(lateSince) })}</p>}
    </>
  );
}
