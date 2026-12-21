import { useDateTimeFormatter } from '@attraccess/plugins-frontend-ui';
import type { MqttServerConnectionStatus } from '@attraccess/react-query-client';
import { useEditorTranslations } from '../form/useEditorTranslations';

function isToday(date: Date): boolean {
  return date.toDateString() === new Date().toDateString();
}

/**
 * The extra line under a status chip, in the server list and the editor header: the error, or since when a connection
 * is being retried (with the date when that was not today).
 */
export function useStatusDetail(status: MqttServerConnectionStatus | undefined): string | null {
  const { t } = useEditorTranslations();
  const formatTime = useDateTimeFormatter({ showDate: false });
  const formatDateTime = useDateTimeFormatter();
  if (!status) return null;
  if (status.state === 'error') return status.lastError;
  if (status.state !== 'connecting' || !status.since) return null;
  const since = new Date(status.since);
  if (Number.isNaN(since.getTime())) return null;
  const time = isToday(since) ? formatTime(since) : formatDateTime(since);
  return t('status.retryingSince', { time: String(time) });
}
