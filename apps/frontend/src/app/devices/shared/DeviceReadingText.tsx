import type { DeviceReadingDto } from '@attraccess/react-query-client';
import { useDateTimeFormatter } from '@attraccess/plugins-frontend-ui';
import { deviceReasonText } from '@attraccess/application-models';
import { useDeviceValueText, type DeviceValueKind } from './useDeviceValueText';
import { useSharedTranslations } from './useSharedTranslations';

interface DeviceReadingTextProps {
  kind: DeviceValueKind;
  reading: DeviceReadingDto;
  /** Says why there is no value and what was last known. */
  isDetailed?: boolean;
}

/** A value as it is now. One that is not available says so, and is never shown as 0 or off. */
export function DeviceReadingText({ kind, reading, isDetailed }: Readonly<DeviceReadingTextProps>) {
  const { t, language } = useSharedTranslations();
  const valueText = useDeviceValueText();
  const formatTime = useDateTimeFormatter();
  const { available, value, reason, lastKnown } = reading;

  if (available && value !== null) return <span className="font-medium wrap-anywhere">{valueText(kind, value)}</span>;
  if (!isDetailed) return <span className="text-muted">{t('unavailable')}</span>;

  const why = deviceReasonText(reason, language);
  return (
    <span className="text-muted wrap-anywhere">
      {why ? t('unavailableBecause', { reason: why }) : t('unavailable')}
      {lastKnown && (
        <span className="block text-xs">
          {t(lastKnown.observedAt ? 'lastKnownAt' : 'lastKnown', {
            value: valueText(kind, lastKnown.value),
            time: formatTime(lastKnown.observedAt),
          })}
        </span>
      )}
    </span>
  );
}
