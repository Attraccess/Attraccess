import { useMemo } from 'react';
import { useReservationsTranslations } from '../i18n';
import { allowedDurations, spanFrom, type DurationLimits } from '../lib/bookingTime';
import { useFormatters } from '../lib/useFormatters';
import { SelectField } from '../shared/SelectField';

interface Props {
  startTime: string;
  timezone: string;
  limits: DurationLimits;
  /** The duration of the booking as it is; always offered. */
  currentMinutes: number;
  /** The longest free duration from the start, as the server says. */
  longestMinutes: number;
  value: number;
  onChange: (minutes: number) => void;
}

/** When a running booking ends: every allowed end from now on that is free. */
export function EndTimeField(props: Readonly<Props>) {
  const { startTime, timezone, limits, currentMinutes, longestMinutes, value, onChange } = props;
  const { t } = useReservationsTranslations();
  const format = useFormatters(timezone);
  const options = useMemo(() => {
    const now = Date.now();
    const durations = allowedDurations(limits).filter(
      (minutes) => minutes <= longestMinutes && new Date(spanFrom(startTime, minutes).endTime).getTime() > now,
    );
    return [...new Set([...durations, currentMinutes])]
      .sort((a, b) => a - b)
      .map((minutes) => ({
        key: String(minutes),
        label: `${format.end(startTime, spanFrom(startTime, minutes).endTime)} (${format.duration(minutes)})`,
      }));
  }, [limits, longestMinutes, startTime, currentMinutes, format]);
  return (
    <SelectField
      label={t('booking.end')}
      value={String(value)}
      onChange={(key) => onChange(Number(key))}
      options={options}
      data-cy="reservations-booking-end"
    />
  );
}
