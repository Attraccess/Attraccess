import { CalendarCell, CalendarCellIndicator } from '@heroui/react';
import type { CalendarDate } from '@internationalized/date';
import type { DayMark } from '../lib/types';
import { TodayInFill } from './TodayInFill';

const MARK_CLASS: Record<DayMark, string> = {
  none: 'rv:hidden',
  some: 'rv:bg-warning',
  mostly: 'rv:bg-success',
};

/** Today has a ring and the chosen day is filled; on the same day `TodayInFill` shows both. */
const TODAY_CLASS = 'rv:ring-2 rv:ring-accent rv:ring-inset';

interface Props {
  date: CalendarDate;
  mark: DayMark;
  isToday: boolean;
  /** Id of the `CalendarLegend`, whose entries describe the mark to screen readers. */
  legendId: string;
}

/** A day of the `BookingCalendar`. */
export function CalendarDay({ date, mark, isToday, legendId }: Readonly<Props>) {
  return (
    <CalendarCell
      date={date}
      className={`rv:data-[outside-month=true]:invisible ${isToday ? TODAY_CLASS : ''}`}
      // The cell drops `aria-describedby`, so it is added to the element itself.
      render={(cell) => {
        const described = [cell['aria-describedby'], mark !== 'none' && `${legendId}-${mark}`];
        return <div {...cell} aria-describedby={described.filter(Boolean).join(' ') || undefined} />;
      }}
    >
      {({ formattedDate, isSelected }) => (
        <>
          {formattedDate}
          {isToday && isSelected && <TodayInFill />}
          <CalendarCellIndicator className={`rv:w-4 ${MARK_CLASS[mark]}`} data-mark={mark} />
        </>
      )}
    </CalendarCell>
  );
}
