import type { MqttServerConnectionStatus } from '@attraccess/react-query-client';
import { Chip } from '@heroui/react';
import { useEditorTranslations } from '../form/useEditorTranslations';

type StatusState = MqttServerConnectionStatus['state'];

const COLORS: Record<StatusState, 'success' | 'warning' | 'danger' | 'default'> = {
  connected: 'success',
  connecting: 'warning',
  error: 'danger',
  not_in_use: 'default',
};

const LABEL_KEYS: Record<StatusState, string> = {
  connected: 'status.connected',
  connecting: 'status.connecting',
  error: 'status.error',
  not_in_use: 'status.notInUse',
};

/** Sort position of a state: errors first, then what is still trying, then what works, then what is idle. */
export const STATUS_SEVERITY: Record<StatusState, number> = { error: 0, connecting: 1, connected: 2, not_in_use: 3 };

export function formatSinceTime(since: string | null): string {
  if (!since) return '';
  const date = new Date(since);
  if (Number.isNaN(date.getTime())) return '';
  return date.toLocaleTimeString(undefined, { hour: '2-digit', minute: '2-digit' });
}

/** The extra line under a chip: the error, or since when a connection is being retried. */
export function useStatusDetail(status: MqttServerConnectionStatus | undefined): string | null {
  const { t } = useEditorTranslations();
  if (!status) return null;
  if (status.state === 'error') return status.lastError;
  if (status.state === 'connecting') {
    const time = formatSinceTime(status.since);
    return time ? t('status.retryingSince', { time }) : null;
  }
  return null;
}

/** The connection state of an MQTT server as a chip. Nothing until the first status answer arrived. */
export function MqttServerStatusChip({
  status,
  'data-cy': dataCy,
}: Readonly<{ status: MqttServerConnectionStatus | undefined; 'data-cy'?: string }>) {
  const { t } = useEditorTranslations();
  if (!status) return null;
  return (
    <Chip color={COLORS[status.state]} variant="soft" size="sm" data-cy={dataCy} data-state={status.state}>
      {t(LABEL_KEYS[status.state])}
    </Chip>
  );
}
