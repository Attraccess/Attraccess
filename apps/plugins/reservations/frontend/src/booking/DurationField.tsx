import { Label, ToggleButton, ToggleButtonGroup } from '@heroui/react';
import { useId, useMemo } from 'react';
import { useReservationsTranslations } from '../i18n';
import { allowedDurations, type DurationLimits } from '../lib/bookingTime';
import { formatDuration } from '../lib/time';
import { SelectField } from '../shared/SelectField';

interface Props {
  /** Durations to pick with one press. */
  presets: number[];
  limits: DurationLimits;
  value: number;
  onChange: (minutes: number) => void;
}

/** How long: the usual durations as buttons, every other allowed one in the list below. */
export function DurationField({ presets, limits, value, onChange }: Readonly<Props>) {
  const { t, language } = useReservationsTranslations();
  const labelId = useId();
  const { minDurationMinutes, maxDurationMinutes, timeStepMinutes } = limits;
  const options = useMemo(
    () =>
      allowedDurations({ minDurationMinutes, maxDurationMinutes, timeStepMinutes }).map((minutes) => ({
        key: String(minutes),
        label: formatDuration(minutes, language),
      })),
    [minDurationMinutes, maxDurationMinutes, timeStepMinutes, language],
  );
  return (
    <div className="rv:flex rv:flex-col rv:gap-2">
      <Label id={labelId}>{t('booking.howLong')}</Label>
      <ToggleButtonGroup
        aria-labelledby={labelId}
        selectionMode="single"
        disallowEmptySelection
        isDetached
        className="rv:grid rv:w-full rv:grid-cols-2 rv:sm:grid-cols-4"
        selectedKeys={presets.includes(value) ? [String(value)] : []}
        onSelectionChange={(keys) => {
          const [key] = keys;
          if (key !== undefined) onChange(Number(key));
        }}
        data-cy="reservations-booking-presets"
      >
        {presets.map((minutes) => (
          <ToggleButton key={minutes} id={String(minutes)} className="rv:w-full rv:min-w-0">
            {formatDuration(minutes, language)}
          </ToggleButton>
        ))}
      </ToggleButtonGroup>
      <SelectField
        label={t('booking.duration')}
        value={String(value)}
        onChange={(key) => onChange(Number(key))}
        options={options}
        data-cy="reservations-booking-duration"
      />
    </div>
  );
}
