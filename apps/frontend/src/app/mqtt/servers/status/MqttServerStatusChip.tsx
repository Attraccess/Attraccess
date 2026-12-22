import type { MqttServerConnectionStatus } from '@attraccess/react-query-client';
import { Chip, Tooltip, TooltipContent, TooltipTrigger } from '@heroui/react';
import { useEditorTranslations } from '../form/useEditorTranslations';

type ChipState = MqttServerConnectionStatus['state'] | 'unknown';

const COLORS: Record<ChipState, 'success' | 'warning' | 'danger' | 'default'> = {
  connected: 'success',
  connecting: 'warning',
  error: 'danger',
  not_in_use: 'default',
  unknown: 'default',
};

const LABEL_KEYS: Record<ChipState, string> = {
  connected: 'status.connected',
  connecting: 'status.connecting',
  error: 'status.error',
  not_in_use: 'status.notInUse',
  unknown: 'status.unknown',
};

/**
 * The connection state of an MQTT server as a chip. A server the status answer does not list, or a status that could
 * not be loaded, shows as unknown. "Not in use" explains itself in a tooltip.
 */
export function MqttServerStatusChip({
  status,
  'data-cy': dataCy,
}: Readonly<{ status: MqttServerConnectionStatus | undefined; 'data-cy'?: string }>) {
  const { t } = useEditorTranslations();
  const state: ChipState = status?.state ?? 'unknown';
  const label = t(LABEL_KEYS[state]);
  const chip = (
    <Chip color={COLORS[state]} variant="soft" size="sm" data-cy={dataCy} data-state={state}>
      <span aria-hidden>{label}</span>
      <span className="sr-only">{t('status.ariaLabel', { state: label })}</span>
    </Chip>
  );
  if (state !== 'not_in_use') return chip;
  return (
    <Tooltip>
      <TooltipTrigger tabIndex={0}>{chip}</TooltipTrigger>
      <TooltipContent showArrow>{t('status.notInUseHint')}</TooltipContent>
    </Tooltip>
  );
}
