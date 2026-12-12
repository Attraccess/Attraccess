import { type LocalDate, addLocalDays, localMinutesOfDay } from '../time/zone';
import { sameDay } from './planner';

export const MAX_SUGGESTIONS = 4;
/** Local hours that count as "later" on today, tomorrow and the days after. */
const LATER_TODAY = 18 * 60;
const LATER_TOMORROW = 12 * 60;
const LATER_DAYS = 13 * 60;

export type SuggestionKind = 'next' | 'laterToday' | 'tomorrow' | 'later';

export interface Suggestion {
  kind: SuggestionKind;
  start: Date;
}

/**
 * Picks up to four different free starts while the days are walked in order: the next one at all, one this evening,
 * tomorrow's first and one tomorrow afternoon, then one for each following day.
 */
export class SuggestionCollector {
  private readonly found: Suggestion[] = [];
  private readonly tomorrow: LocalDate;

  constructor(
    private readonly today: LocalDate,
    private readonly timeZone: string,
  ) {
    this.tomorrow = addLocalDays(today, 1);
  }

  /** Adds one day's free starts (earliest first); true once enough is found. */
  add(day: LocalDate, starts: Date[]): boolean {
    if (starts.length === 0) return false;
    const from = (minutes: number) => starts.find((start) => localMinutesOfDay(start, this.timeZone) >= minutes);
    if (this.found.length === 0) this.push('next', starts[0]);
    if (sameDay(day, this.today)) {
      this.push('laterToday', from(LATER_TODAY));
    } else if (sameDay(day, this.tomorrow)) {
      this.push('tomorrow', starts[0]);
      this.push('tomorrow', from(LATER_TOMORROW));
    } else {
      this.push('later', from(LATER_DAYS) ?? starts[0]);
    }
    return this.found.length >= MAX_SUGGESTIONS;
  }

  private push(kind: SuggestionKind, start: Date | undefined): void {
    if (!start || this.found.length >= MAX_SUGGESTIONS) return;
    if (this.found.some((suggestion) => suggestion.start.getTime() === start.getTime())) return;
    this.found.push({ kind, start });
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
