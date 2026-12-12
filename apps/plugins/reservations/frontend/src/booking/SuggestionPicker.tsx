import { Label, ToggleButton, ToggleButtonGroup } from '@heroui/react';
import { useId } from 'react';
import { useReservationsTranslations } from '../i18n';
import { localDateOf, toDateKey } from '../lib/time';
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

/** The free times the server suggests; one of them is always selected. */
export function SuggestionPicker({ suggestions, timezone, today, value, onChange }: Readonly<Props>) {
  const { t } = useReservationsTranslations();
  const format = useFormatters(timezone);
  const labelId = useId();

  const caption = ({ kind, startTime }: BookingSuggestion) => {
    const day = format.day(startTime);
    if (kind === 'laterToday') return t('booking.suggestion.laterToday');
    if (kind === 'tomorrow') return t('booking.suggestion.tomorrow', { day });
    if (kind === 'later') return day;
    const isToday = toDateKey(localDateOf(new Date(startTime), timezone)) === today;
    return isToday ? t('booking.suggestion.next') : t('booking.suggestion.nextOn', { day });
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
            className="rv:h-auto rv:w-full rv:min-w-0 rv:flex-col rv:items-start rv:gap-0 rv:rounded-xl rv:py-2 rv:text-start rv:whitespace-normal"
          >
            <span className="rv:text-xs rv:font-normal">{caption(suggestion)}</span>{' '}
            <span className="rv:tabular-nums">{format.times(suggestion.startTime, suggestion.endTime)}</span>
          </ToggleButton>
        ))}
      </ToggleButtonGroup>
    </div>
  );
}
