import { Button } from '@attraccess/plugins-frontend-ui';
import { useState } from 'react';
import { useReservationsTranslations } from '../i18n';
import { formatMonth, formatMonthShort, monthOf } from '../lib/months';
import { useFormatters } from '../lib/useFormatters';
import { DateNavigation } from './DateNavigation';
import { TodayInFill } from './TodayInFill';

const TODAY_RING = 'rv:ring-2 rv:ring-accent rv:ring-inset';

interface Props {
  /** The month the calendar shows, `YYYY-MM`: the year to start with. */
  month: string;
  /** The month of the chosen day, `YYYY-MM`. */
  chosen: string;
  today: string;
  lastDay: string;
  timezone: string;
  onSelect: (month: string) => void;
}

/** Jumps to any month that can be booked. The month of the chosen day is filled, the current one has a ring. */
export function MonthPicker({ month, chosen, today, lastDay, timezone, onSelect }: Readonly<Props>) {
  const { t } = useReservationsTranslations();
  const format = useFormatters(timezone);
  const [year, setYear] = useState(Number(month.slice(0, 4)));
  const first = monthOf(today);
  const last = monthOf(lastDay);
  const months = Array.from({ length: 12 }, (_, index) => `${year}-${String(index + 1).padStart(2, '0')}`);

  return (
    <div className="rv:flex rv:flex-col rv:gap-3" data-cy="reservations-month-picker">
      <DateNavigation
        previousLabel={t('booking.previousYear')}
        nextLabel={t('booking.nextYear')}
        onPrevious={year > Number(first.slice(0, 4)) ? () => setYear(year - 1) : undefined}
        onNext={year < Number(last.slice(0, 4)) ? () => setYear(year + 1) : undefined}
        onToday={() => onSelect(first)}
      >
        <span className="rv:text-sm rv:font-medium" aria-live="polite">
          {year}
        </span>
      </DateNavigation>
      <div className="rv:grid rv:grid-cols-3 rv:gap-2" role="group" aria-label={t('booking.pickMonth')}>
        {months.map((entry) => (
          <Button
            key={entry}
            size="sm"
            variant={entry === chosen ? 'primary' : 'tertiary'}
            className={`rv:w-full ${entry === first ? TODAY_RING : ''}`}
            aria-label={formatMonth(entry, format.locale)}
            aria-current={entry === first ? 'date' : undefined}
            aria-pressed={entry === chosen}
            autoFocus={entry === month}
            isDisabled={entry < first || entry > last}
            onPress={() => onSelect(entry)}
          >
            {formatMonthShort(entry, format.locale)}
            {entry === first && entry === chosen && <TodayInFill />}
          </Button>
        ))}
      </div>
      <p className="rv:text-sm rv:text-muted">{t('booking.bookUntil', { day: format.dayKey(lastDay) })}</p>
    </div>
  );
}
