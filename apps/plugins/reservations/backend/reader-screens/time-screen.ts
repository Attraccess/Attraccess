import type { ReaderUiButtonNode, ReaderUiNode, ReaderUiScreen } from '@attraccess/plugins-backend-sdk';
import type { DayPlan } from '../booking-options/day-plan';
import { formatTime } from '../notifications/format';
import { isShortening } from '../reservations/rules';
import { compareLocalDates } from '../time/zone';
import type { FlowContext } from './flow-context';
import { dayOrToday, durationText, fullRange, plusMinutes } from './format';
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
}

/** One day with its free times: start and duration with plus and minus, or by a tap on the bar. */
export function timeScreen(
  ctx: FlowContext,
  state: FlowState,
  plan: DayPlan,
  extra: { old?: ChangedBooking; notice?: string } = {},
): ReaderUiScreen {
  const { clock } = ctx;
  const { old, notice } = extra;
  const { durationMinutes, start } = plan;
  // A running booking always has its start, also when the wanted end is not possible.
  const possible = start !== null && plan.starts.some((free) => free.getTime() === start.getTime());
  const end = start && plusMinutes(start, durationMinutes);
  const selected = start && end && possible ? { start, end } : null;
  const unchanged = !!old && !!selected && +selected.start === +old.startTime && +selected.end === +old.endTime;
  const shortening = !!old && !!selected && isShortening(old, selected.start, selected.end);
  const needsApproval = !!old?.needsApproval && !shortening;
  const previous = old && !unchanged ? { start: old.startTime, end: old.endTime } : null;
  const body: ReaderUiNode[] = [
    old?.running ? line(dayOrToday(plan.day, clock), { align: 'center' }) : dayRow(ctx, plan),
    timelineNode(plan, { selected, previous }, clock),
    row([line(t.start(clock), LABEL), line(t.duration(clock), LABEL)]),
    row([startSteps(ctx, plan, old?.running === true), durationSteps(ctx, plan)], 24),
    footer(ctx, { selected, minutes: durationMinutes, notice, needsApproval }),
  ];
  return {
    key: 'time',
    title: old ? (old.running ? t.changeEndTitle(clock) : t.changeTitle(clock)) : reserveTitle(ctx),
    back: 'action',
    body: column(body),
    actions: actionsOf(ctx, !!old, selected !== null && !unchanged),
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

function footer(
  { clock }: FlowContext,
  shown: { selected: { start: Date; end: Date } | null; minutes: number; notice?: string; needsApproval: boolean },
): ReaderUiNode {
  const { selected, minutes, notice, needsApproval } = shown;
  if (notice) return panel('warning', [line(notice)]);
  if (!selected) return line(t.nothingFreeOnDay(durationText(minutes, clock), clock), { align: 'center' });
  const range = line(fullRange(selected.start, selected.end, clock), { align: 'center' });
  return needsApproval ? column([range, line(t.needsApproval(clock), { style: 'small', align: 'center' })], 2) : range;
}

function actionsOf({ clock }: FlowContext, changing: boolean, ready: boolean): ReaderUiButtonNode[] {
  if (changing) return [primary('save', t.saveNewTime(clock), { disabled: !ready })];
  return [
    button('close', t.cancelEntry(clock), { grow: 1 }),
    primary('reserve', t.reserveButton(clock), { grow: 2, disabled: !ready }),
  ];
}
