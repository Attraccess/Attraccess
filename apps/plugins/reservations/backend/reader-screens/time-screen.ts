import type {
  ReaderUiButtonNode,
  ReaderUiNode,
  ReaderUiScreen,
  ReaderUiTimelineDrag,
} from '@attraccess/plugins-backend-sdk';
import type { DayPlan } from '../booking-options/day-plan';
import { formatTime } from '../notifications/format';
import { isShortening } from '../reservations/rules';
import { compareLocalDates } from '../time/zone';
import type { FlowContext } from './flow-context';
import { dayOrToday, durationText, fullRange, plusMinutes } from './format';
import { arrow, button, column, line, panel, primary, row, todayButton } from './nodes';
import { type FlowState, dayNumber, toMinutes } from './state';
import { reserveTitle } from './suggestions-screen';
import { submitLabel } from './submit-label';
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

/** What decides whether a change has to be approved. */
export type ChangeBase = Pick<ChangedBooking, 'startTime' | 'endTime' | 'needsApproval'>;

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
  const needsApproval = approvalNeeded(old, approvalRequired, selected);
  const refused = old?.onlyShorter === true && !!selected && !shortening;
  const note = noteOf(clock, { refused, asked });
  const previous = old && !unchanged ? { start: old.startTime, end: old.endTime } : null;
  const body: ReaderUiNode[] = [
    old?.running ? line(dayOrToday(plan.day, clock), { align: 'center' }) : dayRow(ctx, plan),
    timelineNode(plan, { selected, previous, changing: !!old, drag: dragOf(plan, old) }, clock),
    row([line(t.start(clock), LABEL), line(t.duration(clock), LABEL)]),
    row([startSteps(ctx, plan, old?.running === true), durationSteps(ctx, plan)], 24),
    footer(ctx, {
      selected,
      minutes: durationMinutes,
      notice,
      note,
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

/** A running booking slides its end; any other one slides as a whole, as long as the day has a free start. */
function dragOf(plan: DayPlan, old: ChangedBooking | undefined): ReaderUiTimelineDrag | undefined {
  if (old?.running) return 'end';
  return plan.starts.length > 0 ? 'move' : undefined;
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

/** Whether a manager has to decide on `chosen`: a new booking under approval, or a change that moves or extends one. */
export function approvalNeeded(old: ChangeBase | undefined, approvalRequired: boolean, chosen: Chosen): boolean {
  if (!old) return approvalRequired;
  const shortening = !!chosen && isShortening(old, chosen.start, chosen.end);
  return old.needsApproval && !isAt(chosen, old) && !shortening;
}

/** Why saving is not possible or not needed. What it leads to (approval, maintenance) is said before it, on the review. */
function noteOf(clock: FlowContext['clock'], is: { refused: boolean; asked: boolean }): string | null {
  if (is.refused) return t.onlyShorter(clock);
  if (is.asked) return t.newTimeWaiting(clock);
  return null;
}

function footer(
  { clock }: FlowContext,
  shown: { selected: { start: Date; end: Date } | null; minutes: number; notice?: string; note: string | null },
): ReaderUiNode {
  const { selected, minutes, notice, note } = shown;
  if (notice) return panel('warning', [line(notice)]);
  if (!selected) return line(t.nothingFreeOnDay(durationText(minutes, clock), clock), { align: 'center' });
  const range = line(fullRange(selected.start, selected.end, clock), { align: 'center' });
  if (!note) return range;
  return column([range, line(note, { style: 'small', align: 'center' })], 2);
}

/** `start` is left out while there is nothing to save. */
function actionsOf(
  { clock }: FlowContext,
  { changing, needsApproval, start }: { changing: boolean; needsApproval: boolean; start?: Date },
): ReaderUiButtonNode[] {
  const disabled = !start;
  const label = submitLabel(clock, { changing, needsApproval, start });
  if (changing) return [primary('save', label, { disabled })];
  return [button('close', t.cancelEntry(clock), { grow: 1 }), primary('reserve', label, { grow: 2, disabled })];
}
