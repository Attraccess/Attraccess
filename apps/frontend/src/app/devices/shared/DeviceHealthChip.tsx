import { Chip } from '@heroui/react';
import type { DeviceHealthDto, DeviceHealthState, DeviceMissingReason } from '@attraccess/react-query-client';
import { deviceReasonText } from './deviceReasonText';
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
}

/** Whether a device can be used now, with the reason when not. A part that is gone says nothing about the device. */
export function DeviceHealthChip({ health, missing }: Readonly<DeviceHealthChipProps>) {
  const { t, language } = useSharedTranslations();
  const isGone = missing === 'device_missing' || missing === 'provider_missing';
  const reason = missing ? t(`missing.${missing}`) : deviceReasonText(health.reason, language);
  return (
    <span className="inline-flex max-w-72 flex-col items-start gap-0.5">
      <Chip size="sm" variant="soft" color={isGone ? 'warning' : COLORS[health.state]}>
        {t(isGone ? 'health.missing' : `health.${health.state}`)}
      </Chip>
      {reason && <span className="text-xs text-muted wrap-anywhere">{reason}</span>}
    </span>
  );
}
