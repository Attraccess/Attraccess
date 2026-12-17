import { Label, ToggleButton, ToggleButtonGroup } from '@heroui/react';
import { useId } from 'react';
import { useReservationsTranslations } from '../i18n';
import type { BookingSuggestion } from '../lib/types';
import { useFormatters } from '../lib/useFormatters';

interface Props {
  suggestions: BookingSuggestion[];
  timezone: string;
  /** The chosen day, `YYYY-MM-DD`: the suggestions are its free times. */
  day: string;
  /** Start of the selected suggestion. */
  value: string | null;
  onChange: (startTime: string) => void;
  /** Set while the suggestions shown are still the ones of the day or duration before. */
  isDisabled?: boolean;
}

/** The free times of the chosen day that the server suggests; one of them is always selected. */
export function SuggestionPicker({ suggestions, timezone, day, value, onChange, isDisabled }: Readonly<Props>) {
  const { t } = useReservationsTranslations();
  const format = useFormatters(timezone);
  const labelId = useId();
  return (
    <div className="rv:flex rv:flex-col rv:gap-2">
      <Label id={labelId}>{t('booking.freeTimesOn', { day: format.dayKey(day) })}</Label>
      <ToggleButtonGroup
        aria-labelledby={labelId}
        selectionMode="single"
        disallowEmptySelection
        isDetached
        isDisabled={isDisabled}
        className="rv:grid rv:w-full rv:grid-cols-1 rv:sm:grid-cols-2"
        selectedKeys={value ? [value] : []}
        onSelectionChange={(keys) => {
          const [key] = keys;
          if (key !== undefined) onChange(String(key));
        }}
        data-cy="reservations-booking-suggestions"
      >
        {suggestions.map((suggestion) => (
          <ToggleButton
            key={suggestion.startTime}
            id={suggestion.startTime}
            className="rv:h-full rv:w-full rv:min-w-0 rv:rounded-xl rv:py-2 rv:whitespace-normal rv:tabular-nums"
          >
            {format.times(suggestion.startTime, suggestion.endTime)}
          </ToggleButton>
        ))}
      </ToggleButtonGroup>
    </div>
  );
}
