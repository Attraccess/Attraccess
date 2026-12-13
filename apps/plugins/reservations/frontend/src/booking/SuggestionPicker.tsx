import { Label, ToggleButton, ToggleButtonGroup } from '@heroui/react';
import { useId } from 'react';
import { useReservationsTranslations } from '../i18n';
import { addLocalDays, fromDateKey, localDateOf, toDateKey } from '../lib/time';
import type { BookingSuggestion } from '../lib/types';
import { useFormatters } from '../lib/useFormatters';

interface Props {
  suggestions: BookingSuggestion[];
  timezone: string;
  /** Today in the plugin timezone, `YYYY-MM-DD`. */
  today: string;
  /** Start of the selected suggestion. */
  value: string | null;
  onChange: (startTime: string) => void;
}

const nextDayOf = (dateKey: string): string | null => {
  const day = fromDateKey(dateKey);
  return day && toDateKey(addLocalDays(day, 1));
};

/** The free times the server suggests; one of them is always selected. */
export function SuggestionPicker({ suggestions, timezone, today, value, onChange }: Readonly<Props>) {
  const { t } = useReservationsTranslations();
  const format = useFormatters(timezone);
  const labelId = useId();

  // The same captions as on the readers.
  const caption = ({ kind, startTime }: BookingSuggestion) => {
    const date = toDateKey(localDateOf(new Date(startTime), timezone));
    if (date === today) return t(kind === 'next' ? 'booking.suggestion.next' : 'booking.suggestion.laterToday');
    const day = format.day(startTime);
    return date === nextDayOf(today) ? t('booking.suggestion.tomorrow', { day }) : day;
  };

  return (
    <div className="rv:flex rv:flex-col rv:gap-2">
      <Label id={labelId}>{t('booking.when')}</Label>
      <ToggleButtonGroup
        aria-labelledby={labelId}
        selectionMode="single"
        disallowEmptySelection
        isDetached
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
            className="rv:h-full rv:w-full rv:min-w-0 rv:flex-col rv:items-start rv:gap-0 rv:rounded-xl rv:py-2 rv:text-start rv:whitespace-normal"
          >
            <span className="rv:text-xs rv:font-normal">{caption(suggestion)}</span>{' '}
            <span className="rv:tabular-nums">{format.times(suggestion.startTime, suggestion.endTime)}</span>
          </ToggleButton>
        ))}
      </ToggleButtonGroup>
    </div>
  );
}
