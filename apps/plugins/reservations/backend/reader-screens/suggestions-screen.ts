import { READER_UI_SCREEN_LIMITS, type ReaderUiNode, type ReaderUiScreen } from '@attraccess/plugins-backend-sdk';
import type { BookingOptions } from '../booking-options/booking-options.service';
import { maintenanceDuring } from '../booking-options/maintenance';
import { formatTime } from '../notifications/format';
import type { LocalDate } from '../time/zone';
import { type FlowContext, nameWithin } from './flow-context';
import { dayOrToday, durationText, plusMinutes, timeRange } from './format';
import { maintenanceNote } from './maintenance-note';
import { button, column, line, panel, primary, row } from './nodes';
import { type FlowState, dayNumber, fromMinutes, toMinutes } from './state';
import { screenTexts as t } from './texts';

export const reserveTitle = (ctx: FlowContext): string => {
  const { clock } = ctx;
  return t.reserveTitle(
    nameWithin(ctx, READER_UI_SCREEN_LIMITS.maxTitleChars, t.reserveTitle('', clock).length),
    clock,
  );
};

/** Second step, after the day: a duration and up to four free times on that day, one chosen already. */
export function suggestionsScreen(ctx: FlowContext, options: BookingOptions, day: LocalDate): ReaderUiScreen {
  const { durationMinutes, presets, preselected, shorterHelps } = options;
  const offers = options.suggestions.map(({ start }) => ({ start: toMinutes(start) }));
  const state: FlowState = {
    minutes: durationMinutes,
    offers,
    pick: Math.max(0, preselected),
    day: dayNumber(day),
    // Back leads to the calendar this came from, and a tap on a day there leads here again.
    pickDay: true,
  };
  return offersScreen(ctx, state, {
    presets,
    day,
    needsApproval: options.settings.approvalRequired,
    shorterHelps,
    maintenance: maintenanceNear(options, offers, durationMinutes).map(({ startTime, endTime }) => ({
      start: startTime.getTime(),
      end: endTime && endTime.getTime(),
    })),
  });
}

/**
 * For each offered time the first maintenance window it overlaps: the only one its warning names (`maintenanceNote`).
 * The screen keeps them in its state, which the host limits to a few kilobytes, so a resource with many planned
 * windows must not bring them all along. Earliest first, at most one per offer.
 */
function maintenanceNear(options: BookingOptions, offers: { start: number }[], durationMinutes: number) {
  const firsts = offers.flatMap(({ start }) => {
    const from = fromMinutes(start);
    return maintenanceDuring(options.maintenance, from, plusMinutes(from, durationMinutes)).slice(0, 1);
  });
  return [...new Set(firsts)].sort((a, b) => a.startTime.getTime() - b.startTime.getTime());
}

/** What the screen shows besides its state; kept in the state, so choosing another time needs no new search. */
interface OffersData {
  presets: number[];
  day: LocalDate;
  /** A manager has to approve a booking here. */
  needsApproval: boolean;
  shorterHelps: boolean;
  /** Epoch milliseconds; `end` null: no known end. */
  maintenance: { start: number; end: number | null }[];
}

type OffersState = FlowState & { data?: OffersData };

/** The same screen with another offer chosen; null when the state does not fit. */
export function withPick(ctx: FlowContext, state: OffersState, pick: number): ReaderUiScreen | null {
  return state.data && state.offers?.[pick] ? offersScreen(ctx, { ...state, pick }, state.data) : null;
}

function offersScreen(ctx: FlowContext, state: FlowState, data: OffersData): ReaderUiScreen {
  const { clock } = ctx;
  const { offers = [], minutes = 0, pick = 0 } = state;
  const durations = data.presets.map((preset) =>
    button('duration', durationText(preset, clock), { value: preset, selected: preset === minutes }),
  );
  const chosen = offers[pick];
  const body: ReaderUiNode[] = [
    line(dayOrToday(data.day, clock), { style: 'title' }),
    line(t.howLong(clock), { style: 'small' }),
    row(durations),
  ];
  if (chosen) {
    const buttons = offers.map((offer, index) => offerButton(ctx, offer, minutes, index, index === pick));
    body.push(line(t.when(clock), { style: 'small' }));
    for (let i = 0; i < buttons.length; i += 2) body.push(row(buttons.slice(i, i + 2)));
    if (data.needsApproval) body.push(line(t.bookingNeedsApproval(clock), { style: 'small' }));
    const start = fromMinutes(chosen.start);
    const windows = data.maintenance.map(({ start: from, end }) => ({
      startTime: new Date(from),
      endTime: end === null ? null : new Date(end),
    }));
    const warning = maintenanceNote(windows, { start, end: plusMinutes(start, minutes) }, clock);
    if (warning) body.push(panel('warning', [line(warning, { style: 'small' })]));
  } else {
    const lines = [line(t.nothingFreeOnDay(durationText(minutes, clock), clock))];
    if (data.shorterHelps) lines.push(line(t.tryShorter(clock)));
    body.push(panel('warning', lines));
  }
  const submit = data.needsApproval ? t.requestAt : t.reserveAt;
  const saved: OffersState = { ...state, data };
  return {
    key: 'suggestions',
    title: reserveTitle(ctx),
    body: column(body),
    back: 'action',
    ...(chosen && {
      actions: [
        button('other', t.otherTime(clock), { grow: 1 }),
        primary('reserve', submit(formatTime(fromMinutes(chosen.start), clock), clock), { grow: 2 }),
      ],
    }),
    state: saved,
  };
}

function offerButton(ctx: FlowContext, offer: { start: number }, minutes: number, index: number, selected: boolean) {
  const start = fromMinutes(offer.start);
  return button('offer', timeRange(start, plusMinutes(start, minutes), ctx.clock), {
    value: index,
    selected,
  });
}
