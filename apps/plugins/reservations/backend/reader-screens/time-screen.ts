import type { ReaderUiButtonNode, ReaderUiNode, ReaderUiScreen } from '@attraccess/plugins-backend-sdk';
import type { DayPlan } from '../booking-options/day-plan';
import { formatTime } from '../notifications/format';
import { isShortening } from '../reservations/rules';
import { compareLocalDates } from '../time/zone';
import type { FlowContext } from './flow-context';
import { dayOrToday, durationText, fullRange, plusMinutes } from './format';
import { maintenanceNote } from './maintenance-note';
import { arrow, button, column, line, panel, primary, row, todayButton } from './nodes';
import { type FlowState, dayNumber, toMinutes } from './state';
import { reserveTitle } from './suggestions-screen';
import { screenTexts as t } from './texts';
import { timelineNode } from './timeline';

const STEP_WIDTH = 64;

/** The booking a change starts from. */
export interface ChangedBooking {
  startTime: Date;
  endTime: Date;
  /** It runs already: only its end changes. */
  running: boolean;
  /** Moving or extending it has to be approved; shortening never has. */
  needsApproval: boolean;
  /** The new time that was asked for already and still waits. */
  requested: { startTime: Date; endTime: Date } | null;
  /** The person may not book here (any more): time can be given back, but not moved or added. */
  onlyShorter: boolean;
}

type Chosen = { start: Date; end: Date } | null;

const isAt = (chosen: Chosen, time: { startTime: Date; endTime: Date } | null | undefined): boolean =>
  !!chosen && !!time && +chosen.start === +time.startTime && +chosen.end === +time.endTime;

/** One day with its free times: start and duration with plus and minus, or by a tap on the bar. */
export function timeScreen(
  ctx: FlowContext,
  state: FlowState,
  plan: DayPlan,
  extra: { old?: ChangedBooking; notice?: string; approvalRequired?: boolean } = {},
): ReaderUiScreen {
  const { clock } = ctx;
  const { old, notice, approvalRequired = false } = extra;
  const { durationMinutes, start } = plan;
  // A running booking always has its start, also when the wanted end is not possible.
  const possible = start !== null && plan.starts.some((free) => free.getTime() === start.getTime());
  const end = start && plusMinutes(start, durationMinutes);
  const selected: Chosen = start && end && possible ? { start, end } : null;
  const unchanged = isAt(selected, old);
  const asked = isAt(selected, old?.requested);
  const shortening = !!old && !!selected && isShortening(old, selected.start, selected.end);
  const needsApproval = old ? old.needsApproval && !unchanged && !shortening : approvalRequired;
  const refused = old?.onlyShorter === true && !!selected && !shortening;
  const note = noteOf(clock, { refused, asked, needsApproval, changing: !!old });
  const previous = old && !unchanged ? { start: old.startTime, end: old.endTime } : null;
  const body: ReaderUiNode[] = [
    old?.running ? line(dayOrToday(plan.day, clock), { align: 'center' }) : dayRow(ctx, plan),
    timelineNode(plan, { selected, previous, changing: !!old }, clock),
    row([line(t.start(clock), LABEL), line(t.duration(clock), LABEL)]),
    row([startSteps(ctx, plan, old?.running === true), durationSteps(ctx, plan)], 24),
    footer(ctx, {
      selected,
      minutes: durationMinutes,
      notice,
      note,
      maintenance: selected && maintenanceNote(plan.maintenance, selected, clock),
    }),
  ];
  return {
    key: 'time',
    title: old ? (old.running ? t.changeEndTitle(clock) : t.changeTitle(clock)) : reserveTitle(ctx),
    back: 'action',
    body: column(body),
    actions: actionsOf(ctx, {
      changing: !!old,
      needsApproval,
      start: unchanged || asked || refused ? undefined : selected?.start,
    }),
    state: {
      ...state,
      minutes: durationMinutes,
      day: dayNumber(plan.day),
      start: start ? toMinutes(start) : undefined,
      bar: toMinutes(plan.bar.start),
    } satisfies FlowState,
  };
}

const LABEL = { style: 'small', align: 'center', fill: true } as const;
const VALUE = { style: 'title', align: 'center', fill: true } as const;

function dayRow({ clock }: FlowContext, { day, today, previousDay, nextDay }: DayPlan): ReaderUiNode {
  return row([
    arrow('day', 'previous', previousDay && dayNumber(previousDay)),
    button('calendar', dayOrToday(day, clock), { icon: 'calendar' }),
    arrow('day', 'next', nextDay && dayNumber(nextDay)),
    todayButton(t.today(clock), dayNumber(today), compareLocalDates(day, today) === 0),
  ]);
}

/** A button that leads to `value`, disabled without one. */
const step = (id: string, text: string, value: number | null | undefined): ReaderUiButtonNode =>
  button(id, text, { w: STEP_WIDTH, ...(value == null ? { disabled: true } : { value }) });

function startSteps({ clock }: FlowContext, { start, starts }: DayPlan, fixed: boolean): ReaderUiNode {
  const value = line(start ? formatTime(start, clock) : '-', VALUE);
  if (fixed) return row([value]);
  const at = start ? starts.findIndex((free) => free.getTime() === start.getTime()) : -1;
  const neighbour = (index: number) => (at >= 0 && starts[index] ? toMinutes(starts[index]) : null);
  return row([step('start', '-', neighbour(at - 1)), value, step('start', '+', neighbour(at + 1))]);
}

const durationSteps = ({ clock }: FlowContext, plan: DayPlan): ReaderUiNode =>
  row([
    step('duration', '-', plan.shorterMinutes),
    line(durationText(plan.durationMinutes, clock), VALUE),
    step('duration', '+', plan.longerMinutes),
  ]);

/** What saving leads to, or why it is not possible. */
function noteOf(
  clock: FlowContext['clock'],
  is: { refused: boolean; asked: boolean; needsApproval: boolean; changing: boolean },
): string | null {
  if (is.refused) return t.onlyShorter(clock);
  if (is.asked) return t.newTimeWaiting(clock);
  if (!is.needsApproval) return null;
  return is.changing ? t.needsApproval(clock) : t.bookingNeedsApproval(clock);
}

function footer(
  { clock }: FlowContext,
  shown: {
    selected: { start: Date; end: Date } | null;
    minutes: number;
    notice?: string;
    note: string | null;
    maintenance: string | null;
  },
): ReaderUiNode {
  const { selected, minutes, notice, note, maintenance } = shown;
  const small = (text: string) => line(text, { style: 'small', align: 'center' });
  // The time the notice moved to may overlap a maintenance as well.
  if (notice) return panel('warning', [line(notice), ...(maintenance ? [small(maintenance)] : [])]);
  if (!selected) return line(t.nothingFreeOnDay(durationText(minutes, clock), clock), { align: 'center' });
  const range = line(fullRange(selected.start, selected.end, clock), { align: 'center' });
  const notes = [note, maintenance].filter((text): text is string => !!text);
  if (notes.length === 0) return range;
  return column([range, ...notes.map(small)], 2);
}

/** `start` is left out while there is nothing to save. */
function actionsOf(
  { clock }: FlowContext,
  { changing, needsApproval, start }: { changing: boolean; needsApproval: boolean; start?: Date },
): ReaderUiButtonNode[] {
  const disabled = !start;
  if (changing) return [primary('save', needsApproval ? t.requestNewTime(clock) : t.saveNewTime(clock), { disabled })];
  const atStart = needsApproval ? t.requestAt : t.reserveAt;
  return [
    button('close', t.cancelEntry(clock), { grow: 1 }),
    primary('reserve', start ? atStart(formatTime(start, clock), clock) : t.reserveButton(clock), {
      grow: 2,
      disabled,
    }),
  ];
}
