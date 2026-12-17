import type { LocalDate } from '../time/zone';

/**
 * What the booking screens remember between two taps. The host keeps it next to the open screen and never sends it to
 * the reader, so it cannot be forged. Times are epoch minutes, days and months numbers like 20261215 and 202612, the
 * same form the buttons carry as `value`.
 */
export interface FlowState {
  /** Wanted duration. */
  minutes?: number;
  offers?: { start: number }[];
  /** The preselected offer. */
  pick?: number;
  day?: number;
  /** The chosen start. */
  start?: number;
  /** The start the person chose last, in minutes of the day: another day keeps the time closest to it. */
  near?: number;
  /** Start of the bar on the time screen. */
  bar?: number;
  /** The month the calendar shows. */
  month?: number;
  /** The calendar is the day step of a new booking: a tap on a day leads to that day's suggestions. */
  pickDay?: boolean;
  /** The booking this is about; on the date screens the one being changed. */
  booking?: number;
  /** `changeCount` of that booking as it was shown, so a change made elsewhere is never overwritten or cancelled unseen. */
  seen?: number;
  /** The change request the question is about. */
  change?: number;
  /** The screen the review before saving came from, which its back button leads to. */
  from?: 'suggestions' | 'time';
  /** Set when the booking was opened from the list: the list's first entry. */
  list?: number;
}

export const toMinutes = (date: Date): number => Math.round(date.getTime() / 60_000);
export const fromMinutes = (minutes: number): Date => new Date(minutes * 60_000);

export const dayNumber = ({ year, month, day }: LocalDate): number => (year * 100 + month) * 100 + day;
export const dayOfNumber = (value: number): LocalDate => ({
  year: Math.floor(value / 10_000),
  month: Math.floor(value / 100) % 100,
  day: value % 100,
});

export const monthNumber = ({ year, month }: Pick<LocalDate, 'year' | 'month'>): number => year * 100 + month;
/** First day of the month. */
export const monthOfNumber = (value: number): LocalDate => ({
  year: Math.floor(value / 100),
  month: value % 100,
  day: 1,
});

/** The month `by` months later (or earlier). */
export function addMonths(value: number, by: number): number {
  const index = Math.floor(value / 100) * 12 + (value % 100) - 1 + by;
  return Math.floor(index / 12) * 100 + (index % 12) + 1;
}
