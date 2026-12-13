import type { ReaderUiScreen } from '@attraccess/plugins-backend-sdk';
import type { MonthPlan } from '../booking-options/booking-options.service';
import type { DayMark } from '../booking-options/planner';
import { type LocalDate, weekdayOf } from '../time/zone';
import type { FlowContext } from './flow-context';
import { dayText, durationText, monthText, shortMonth } from './format';
import { arrow, button, column, line, primary, row, todayButton } from './nodes';
import { type FlowState, addMonths, dayOfNumber, monthNumber, monthOfNumber } from './state';
import { screenTexts as t } from './texts';

const MARKS: Record<DayMark, string> = { none: '-', some: 's', mostly: 'm' };

/** Offers `value` only within the months that can be booked. */
const within = (value: number, from: number, to: number): number | null =>
  value >= from && value <= to ? value : null;

/** One month with the marks for the chosen duration. */
export function calendarScreen(ctx: FlowContext, state: FlowState, plan: MonthPlan): ReaderUiScreen {
  const { clock } = ctx;
  const month = state.month ?? monthNumber(plan.today);
  const first = monthOfNumber(month);
  const [from, to] = [monthNumber(plan.today), monthNumber(plan.lastDay)];
  const inMonth = (day: LocalDate | undefined) => (day && monthNumber(day) === month ? day.day : undefined);
  const today = inMonth(plan.today);
  const selected = inMonth(state.day === undefined ? undefined : dayOfNumber(state.day));
  return {
    key: 'calendar',
    title: t.pickDay(durationText(state.minutes ?? 0, clock), clock),
    back: 'action',
    body: column([
      row([
        arrow('month', 'previous', within(addMonths(month, -1), from, to)),
        button('months', monthText(first, clock)),
        arrow('month', 'next', within(addMonths(month, 1), from, to)),
        todayButton(t.today(clock), from, month === from),
      ]),
      {
        t: 'calendar',
        id: 'day',
        // The week starts on Monday.
        lead: (weekdayOf(first) + 6) % 7,
        days: plan.days.map(({ mark }) => MARKS[mark]).join(''),
        ...(today !== undefined && { today }),
        ...(selected !== undefined && { selected }),
        weekdays: t.weekdays(clock),
        legend: {
          mostly: t.mostlyFree(clock),
          some: t.someLeft(clock),
          today: t.today(clock),
          unavailable: t.unavailable(clock),
        },
      },
    ]),
    state: { ...state, month } satisfies FlowState,
  };
}

/** The months of a year, to jump far ahead. */
export function monthsScreen(
  ctx: FlowContext,
  state: FlowState,
  range: { today: LocalDate; lastDay: LocalDate },
): ReaderUiScreen {
  const { clock } = ctx;
  const [from, to] = [monthNumber(range.today), monthNumber(range.lastDay)];
  const shown = state.month ?? from;
  const year = Math.floor(shown / 100);
  const chosen = state.day === undefined ? undefined : monthNumber(dayOfNumber(state.day));
  const monthButton = (value: number) => {
    const make = value === chosen ? primary : button;
    return make('month', shortMonth(monthOfNumber(value), clock), {
      value,
      current: value === from,
      disabled: within(value, from, to) === null,
    });
  };
  const rows = [1, 4, 7, 10].map((first) => row([0, 1, 2].map((i) => monthButton(year * 100 + first + i))));
  /** The arrows lead to the same month of the other year, or the closest one that can be booked. */
  const otherYear = (by: number) => {
    const target = year + by;
    return target < Math.floor(from / 100) || target > Math.floor(to / 100)
      ? null
      : Math.min(to, Math.max(from, addMonths(shown, by * 12)));
  };
  return {
    key: 'months',
    title: t.pickMonth(clock),
    back: 'action',
    body: column(
      [
        row([
          arrow('year', 'previous', otherYear(-1)),
          line(String(year), { style: 'large', align: 'center', fill: true }),
          arrow('year', 'next', otherYear(1)),
          todayButton(t.today(clock), from, false),
        ]),
        ...rows,
        line(t.bookableUntil(withYear(dayText(range.lastDay, clock), range.lastDay.year), clock), { style: 'small' }),
      ],
      11,
    ),
    state: { ...state, month: shown } satisfies FlowState,
  };
}

const withYear = (text: string, year: number): string => (text.endsWith(String(year)) ? text : `${text} ${year}`);
