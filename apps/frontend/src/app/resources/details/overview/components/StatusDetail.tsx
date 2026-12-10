import { useDateTimeFormatter, useTranslations } from '@attraccess/plugins-frontend-ui';
import { useResourceStatus } from '../model/useResourceStatus';
import de from '../resourceOverview.de.json';
import en from '../resourceOverview.en.json';

/** "since …" next to the chip on phones. */
export function StatusDetail({ resourceId }: Readonly<{ resourceId: number }>) {
  const { t } = useTranslations({ en, de });
  const formatTime = useDateTimeFormatter({ showTime: true });
  const status = useResourceStatus(resourceId);
  if (!status?.since) return null;
  return <span className="text-xs text-muted">{t('status.since', { time: formatTime(status.since, '') })}</span>;
}
