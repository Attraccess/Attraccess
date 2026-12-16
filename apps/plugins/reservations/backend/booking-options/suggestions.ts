import { type LocalDate, addLocalDays, localMinutesOfDay } from '../time/zone';
import { sameDay } from './planner';

export const MAX_SUGGESTIONS = 4;
/** Local hours that count as "later" on today, tomorrow and the days after. */
const LATER_TODAY = 18 * 60;
const LATER_TOMORROW = 12 * 60;
const LATER_DAYS = 13 * 60;

export type SuggestionKind = 'next' | 'laterToday' | 'tomorrow' | 'later' | 'day';

export interface Suggestion {
  kind: SuggestionKind;
  start: Date;
}

/**
 * Picks up to four free starts that do not overlap each other while the days are walked in order: the next one at all, one this evening,
 * tomorrow's first and one tomorrow afternoon, then one for each following day.
 */
export class SuggestionCollector {
  private readonly found: Suggestion[] = [];
  private readonly tomorrow: LocalDate;

  constructor(
    private readonly today: LocalDate,
    private readonly timeZone: string,
    private readonly durationMinutes: number,
  ) {
    this.tomorrow = addLocalDays(today, 1);
  }

  /** Adds one day's free starts (earliest first); true once enough is found. */
  add(day: LocalDate, starts: Date[]): boolean {
    if (starts.length === 0) return false;
    const from = (minutes: number) => starts.filter((start) => localMinutesOfDay(start, this.timeZone) >= minutes);
    if (this.found.length === 0) this.push('next', starts);
    if (sameDay(day, this.today)) {
      this.push('laterToday', from(LATER_TODAY));
    } else if (sameDay(day, this.tomorrow)) {
      this.push('tomorrow', starts);
      this.push('tomorrow', from(LATER_TOMORROW));
    } else {
      const afternoon = from(LATER_DAYS);
      this.push('later', afternoon.length > 0 ? afternoon : starts);
    }
    return this.found.length >= MAX_SUGGESTIONS;
  }

  /**
   * Adds the first of the starts. When that one is offered already there is nothing to add; when it overlaps another
   * suggestion the next one that does not is taken (23:30 and then 00:30, not 00:00).
   */
  private push(kind: SuggestionKind, starts: Date[]): void {
    if (starts.length === 0 || this.found.length >= MAX_SUGGESTIONS) return;
    if (this.found.some((suggestion) => suggestion.start.getTime() === starts[0].getTime())) return;
    const start = starts.find((candidate) => !this.overlapsFound(candidate));
    if (start) this.found.push({ kind, start });
  }

  private overlapsFound(start: Date): boolean {
    const length = this.durationMinutes * 60_000;
    return this.found.some((suggestion) => Math.abs(suggestion.start.getTime() - start.getTime()) < length);
  }

  result(): Suggestion[] {
    return this.found;
  }
}

/** The time that is chosen from the start: this evening when there is one, otherwise the next free one. */
export function preselected(suggestions: Suggestion[]): number {
  const evening = suggestions.findIndex((suggestion) => suggestion.kind === 'laterToday');
  return evening >= 0 ? evening : suggestions.length > 0 ? 0 : -1;
}

/** Local hours from which the suggestions of one chosen day start: the earliest, then midday, afternoon and evening. */
const DAY_SLOTS = [0, 12 * 60, 15 * 60, 18 * 60];

/**
 * The suggestions for one chosen day: the earliest free start and the first one from 12:00, 15:00 and 18:00 on,
 * without doubles and without overlapping each other (23:30 and then 00:30, not 00:00). `starts` is earliest first.
 */
export function suggestForDay(starts: Date[], timeZone: string, durationMinutes: number): Suggestion[] {
  const found: Suggestion[] = [];
  const length = durationMinutes * 60_000;
  for (const from of DAY_SLOTS) {
    const later = starts.filter((start) => localMinutesOfDay(start, timeZone) >= from);
    if (later.length === 0 || found.some((suggestion) => suggestion.start.getTime() === later[0].getTime())) continue;
    const start = later.find((candidate) =>
      found.every((suggestion) => Math.abs(suggestion.start.getTime() - candidate.getTime()) >= length),
    );
    if (start) found.push({ kind: 'day', start });
  }
  return found;
}
