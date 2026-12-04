import { DateTimeDisplay, DurationDisplay } from '@attraccess/plugins-frontend-ui';
import { useMatterTranslations } from '../i18n';
import type { CapabilityValueState } from './api';

type Period = NonNullable<CapabilityValueState['period']>;

/** The period's end minus its start in minutes, when the device sent both system times and they are in order. */
function systimeMinutes(period: Period): number | null {
  if (period.startSystime === null || period.endSystime === null) return null;
  const ms = period.endSystime - period.startSystime;
  return ms > 0 ? ms / 60_000 : null;
}

/**
 * The period a periodic energy value covers. Its timestamps (epoch seconds; matter.js already converts the Matter
 * epoch) are dates: "Period: <start> – <end>". System times count milliseconds since the device booted, so they are
 * never dates: from both only the period's length is shown. Nothing when the device sent neither.
 */
export function EnergyPeriod({ period }: Readonly<{ period: Period | null | undefined }>) {
  const { t } = useMatterTranslations();
  if (!period) return null;
  const { startTimestamp: start, endTimestamp: end } = period;
  if (start !== null || end !== null) {
    return (
      <span className="mt:text-muted" data-cy="matter-capability-period">
        {t('devices.capabilities.period.label')}: {start === null && `${t('devices.capabilities.period.until')} `}
        {start !== null && end === null && `${t('devices.capabilities.period.from')} `}
        {start !== null && <DateTimeDisplay date={start * 1000} />}
        {start !== null && end !== null && ' – '}
        {end !== null && <DateTimeDisplay date={end * 1000} />}
      </span>
    );
  }
  const minutes = systimeMinutes(period);
  if (minutes === null) return null;
  return (
    <span className="mt:text-muted" data-cy="matter-capability-period">
      {t('devices.capabilities.period.length')}: <DurationDisplay minutes={minutes} />
    </span>
  );
}
