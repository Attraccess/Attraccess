import { useDateTimeFormatter } from '@attraccess/plugins-frontend-ui';
import { Chip } from '@heroui/react';
import type { DeviceHealthDto, DeviceHealthState, DeviceMissingReason } from '@attraccess/react-query-client';
import { deviceReasonText } from '@attraccess/application-models';
import { deviceHealthKey } from './deviceHealthKey';
import { useSharedTranslations } from './useSharedTranslations';

const COLORS: Record<`${DeviceHealthState}`, 'success' | 'default' | 'warning' | 'danger'> = {
  reachable: 'success',
  sleeping: 'default',
  stale: 'warning',
  unreachable: 'danger',
  faulted: 'danger',
  unknown: 'default',
};

interface DeviceHealthChipProps {
  health: DeviceHealthDto;
  missing: `${DeviceMissingReason}` | null;
  /** Also says since when the device is like this. */
  hasSince?: boolean;
  /** At the end of a line: the texts below the chip end there too. */
  isAtEnd?: boolean;
}

/** Whether a device can be used now, with the reason when not. A part that is gone says nothing about the device. */
export function DeviceHealthChip({ health, missing, hasSince, isAtEnd }: Readonly<DeviceHealthChipProps>) {
  const { t, language } = useSharedTranslations();
  const formatTime = useDateTimeFormatter();
  const healthKey = deviceHealthKey({ health, missing });
  const reason = missing ? t(`missing.${missing}`) : deviceReasonText(health.reason, language);
  return (
    <span className={`inline-flex max-w-72 flex-col gap-0.5 ${isAtEnd ? 'items-end text-end' : 'items-start'}`}>
      <Chip
        size="sm"
        variant="soft"
        color={healthKey === 'missing' ? 'warning' : COLORS[health.state]}
        className="whitespace-nowrap"
      >
        {t(`health.${healthKey}`)}
      </Chip>
      {reason && <span className="min-w-40 text-xs text-muted wrap-anywhere">{reason}</span>}
      {hasSince && health.since && (
        <span className="text-xs text-muted">{t('since', { time: formatTime(health.since) })}</span>
      )}
    </span>
  );
}
