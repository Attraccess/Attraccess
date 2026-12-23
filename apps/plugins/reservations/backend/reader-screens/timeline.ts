import {
  READER_UI_SCREEN_LIMITS,
  READER_UI_TIMELINE_CELLS,
  type ReaderUiTimelineDrag,
  type ReaderUiTimelineLegend,
  type ReaderUiTimelineNode,
} from '@attraccess/plugins-backend-sdk';
import type { DayPlan } from '../booking-options/day-plan';
import { formatTime } from '../notifications/format';
import type { ReaderClock } from '../reader-ui/texts';
import { minutesBetween, plusMinutes } from './format';
import { screenTexts as t } from './texts';

const CELL_MINUTES = [5, 10] as const;
const TICK_HOURS = [1, 2, 3, 4, 6, 12];
const MAX_TICKS = 5;

interface Span {
  start: Date;
  end: Date;
}

/**
 * The day as a bar: what is free, taken or closed, the chosen time and the one a change replaces. `drag` lets a finger
 * slide along it on readers that can.
 */
export function timelineNode(
  plan: DayPlan,
  marks: { selected: Span | null; previous: Span | null; changing: boolean; drag?: ReaderUiTimelineDrag },
  clock: ReaderClock,
): ReaderUiTimelineNode {
  const { bar } = plan;
  const spanMinutes = minutesBetween(bar.start, bar.end);
  const selected = clip(marks.selected, plan, spanMinutes);
  const previous = clip(marks.previous, plan, spanMinutes);
  return {
    t: 'timeline',
    id: 'bar',
    spanMinutes,
    cells: cellsOf(plan, spanMinutes),
    ...(selected && { selected }),
    ...(previous && { previous }),
    ...(marks.drag && { drag: marks.drag }),
    ticks: ticksOf(bar.start, spanMinutes, clock),
    legend: legendOf(plan, { changing: marks.changing, withPrevious: previous !== undefined }, clock),
  };
}

/** The part of a time that lies on the bar, in minutes from its start. */
function clip(span: Span | null, { bar }: DayPlan, length: number): [number, number] | undefined {
  if (!span) return undefined;
  const from = Math.max(0, minutesBetween(bar.start, span.start));
  const to = Math.min(length, minutesBetween(bar.start, span.end));
  return from < to ? [from, to] : undefined;
}

function cellsOf({ bar, segments }: DayPlan, length: number): string {
  const size = CELL_MINUTES.find((minutes) => length / minutes <= READER_UI_SCREEN_LIMITS.maxTimelineCells) ?? 10;
  const count = Math.max(1, Math.round(length / size));
  let cells = '';
  let segment = 0;
  for (let i = 0; i < count; i += 1) {
    const middle = plusMinutes(bar.start, (i + 0.5) * (length / count)).getTime();
    while (segment < segments.length - 1 && segments[segment].end.getTime() <= middle) segment += 1;
    cells += READER_UI_TIMELINE_CELLS[segments[segment]?.kind ?? 'unavailable'];
  }
  return cells;
}

function ticksOf(start: Date, length: number, clock: ReaderClock): ReaderUiTimelineNode['ticks'] {
  const step = 60 * (TICK_HOURS.find((hours) => Math.floor(length / (hours * 60)) < MAX_TICKS) ?? 12);
  const ticks: ReaderUiTimelineNode['ticks'] = [];
  for (let at = 0; at <= length; at += step) {
    const label = formatTime(plusMinutes(start, at), clock);
    ticks.push({ at, label: at === length && label === '00:00' ? '24:00' : label });
  }
  return ticks;
}

function legendOf(
  { segments }: DayPlan,
  { changing, withPrevious }: { changing: boolean; withPrevious: boolean },
  clock: ReaderClock,
): ReaderUiTimelineNode['legend'] {
  const has = (kind: string) => segments.some((segment) => segment.kind === kind);
  const entries: [ReaderUiTimelineLegend, boolean, string][] = [
    ['free', true, t.legendFree(clock)],
    ['reserved', true, t.legendReserved(clock)],
    ['maintenance', has('maintenance'), t.legendMaintenance(clock)],
    ['own', has('own'), t.legendOwn(clock)],
    ['selected', true, changing ? t.legendNewTime(clock) : t.legendSelected(clock)],
    ['previous', withPrevious, t.legendPrevious(clock)],
  ];
  const shown = entries.filter(([, show]) => show).map(([kind, , label]) => ({ kind, label }));
  // Free is the one colour that explains itself when there is no room for all.
  return shown.length > READER_UI_SCREEN_LIMITS.maxTimelineLegend ? shown.slice(1) : shown;
}
