// Calendar for a hand-picked date range, shared by the CSV export and the statistics pages
import { DateValue, RangeCalendar, RangeValue } from '@heroui/react';
import { CalendarDate } from '@internationalized/date';

interface Props {
  range: RangeValue<DateValue> | null;
  onRangeChange: (range: RangeValue<DateValue>) => void;
  label: string;
  dataCy: string;
}

const renderWeekdayHeader = (day: string) => <RangeCalendar.HeaderCell>{day}</RangeCalendar.HeaderCell>;
const renderDayCell = (date: CalendarDate) => <RangeCalendar.Cell date={date} />;

export function CustomRangeCalendar({ range, onRangeChange, label, dataCy }: Readonly<Props>) {
  return (
    <RangeCalendar
      value={range ?? null}
      onChange={(value) => onRangeChange(value)}
      id="date-range"
      aria-label={label}
      data-cy={dataCy}
    >
      <RangeCalendar.Header>
        <RangeCalendar.Heading />
        <RangeCalendar.NavButton slot="previous" />
        <RangeCalendar.NavButton slot="next" />
      </RangeCalendar.Header>
      <RangeCalendar.Grid>
        <RangeCalendar.GridHeader>{renderWeekdayHeader}</RangeCalendar.GridHeader>
        <RangeCalendar.GridBody>{renderDayCell}</RangeCalendar.GridBody>
      </RangeCalendar.Grid>
    </RangeCalendar>
  );
}
