import {
  READER_UI_CALENDAR_MARKS,
  READER_UI_SCREEN_LIMITS,
  READER_UI_TIMELINE_CELLS,
  READER_UI_TIMELINE_DRAG,
  READER_UI_TIMELINE_LEGEND,
  type ReaderUiCalendarNode,
  type ReaderUiTimelineNode,
} from '@attraccess/plugins-backend-sdk';
import { ID_RE, Reject, checkEnum, checkInt, compact, sanitizeUiText } from './reader-ui.checks';

type NodeRecord = Record<string, unknown>;

const LIMITS = READER_UI_SCREEN_LIMITS;
const CELL_CODES = Object.values(READER_UI_TIMELINE_CELLS);

const record = (value: unknown): NodeRecord => {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) throw new Reject('invalid-shape');
  return value as NodeRecord;
};

const list = (value: unknown, max: number): unknown[] => {
  if (!Array.isArray(value) || value.length > max) throw new Reject('invalid-shape');
  return value;
};

/**
 * Labels inside a calendar or timeline. A legend explains colours ("Maintenance"), so the words reserved for the state
 * of the machine are fine here.
 */
function label(value: unknown, max: number): string {
  if (typeof value !== 'string') throw new Reject('invalid-shape');
  const clean = sanitizeUiText(value);
  if (Array.from(clean).length > max) throw new Reject('text-too-long');
  return clean;
}

function componentId(value: unknown): string {
  if (typeof value !== 'string' || !ID_RE.test(value) || value.startsWith('_')) throw new Reject('bad-id');
  return value;
}

function required(value: unknown, min: number, max: number): number {
  const checked = checkInt(value, min, max);
  if (checked === undefined) throw new Reject('invalid-shape');
  return checked;
}

export function calendarNode(n: NodeRecord): ReaderUiCalendarNode {
  const days = n['days'];
  if (typeof days !== 'string' || days.length < 28 || days.length > 31) throw new Reject('invalid-shape');
  if ([...days].some((mark) => !READER_UI_CALENDAR_MARKS.includes(mark))) throw new Reject('bad-enum');
  const weekdays = list(n['weekdays'], 7);
  if (weekdays.length !== 7) throw new Reject('invalid-shape');
  const legend = record(n['legend']);
  const text = (key: string) => label(legend[key], LIMITS.maxButtonChars);
  return compact({
    t: 'calendar' as const,
    id: componentId(n['id']),
    lead: required(n['lead'], 0, 6),
    days,
    today: checkInt(n['today'], 1, days.length),
    selected: checkInt(n['selected'], 1, days.length),
    weekdays: weekdays.map((day) => label(day, LIMITS.maxWeekdayChars)),
    legend: { mostly: text('mostly'), some: text('some'), today: text('today'), unavailable: text('unavailable') },
  });
}

function range(value: unknown, span: number): [number, number] | undefined {
  if (value === undefined) return undefined;
  const pair = list(value, 2);
  const from = required(pair[0], 0, span);
  return [from, required(pair[1], from, span)];
}

export function timelineNode(n: NodeRecord): ReaderUiTimelineNode {
  const cells = n['cells'];
  if (typeof cells !== 'string' || cells.length === 0 || cells.length > LIMITS.maxTimelineCells) {
    throw new Reject('invalid-shape');
  }
  if ([...cells].some((cell) => !CELL_CODES.includes(cell))) throw new Reject('bad-enum');
  const spanMinutes = required(n['spanMinutes'], 1, LIMITS.maxTimelineMinutes);
  return compact({
    t: 'timeline' as const,
    id: componentId(n['id']),
    spanMinutes,
    cells,
    selected: range(n['selected'], spanMinutes),
    previous: range(n['previous'], spanMinutes),
    drag: checkEnum(n['drag'], READER_UI_TIMELINE_DRAG),
    ticks: list(n['ticks'], LIMITS.maxTimelineTicks).map((tick) => ({
      at: required(record(tick)['at'], 0, spanMinutes),
      label: label(record(tick)['label'], LIMITS.maxTickChars),
    })),
    legend: list(n['legend'], LIMITS.maxTimelineLegend).map((entry) => ({
      kind: checkEnum(
        record(entry)['kind'],
        READER_UI_TIMELINE_LEGEND,
        false,
      ) as ReaderUiTimelineNode['legend'][0]['kind'],
      label: label(record(entry)['label'], LIMITS.maxButtonChars),
    })),
  });
}
