import { READER_UI_SCREEN_LIMITS, type ReaderUiNode, type ReaderUiScreen } from '@attraccess/plugins-backend-sdk';
import type { BookingOptions } from '../booking-options/booking-options.service';
import type { Suggestion } from '../booking-options/suggestions';
import { formatTime } from '../notifications/format';
import { compareLocalDates, localDateOf } from '../time/zone';
import { type FlowContext, nameWithin } from './flow-context';
import { dayOrTomorrow, dayText, durationText, plusMinutes, timeRange, todayOf } from './format';
import { button, column, line, panel, primary, row } from './nodes';
import { type FlowState, fromMinutes, toMinutes } from './state';
import { screenTexts as t } from './texts';

export const reserveTitle = (ctx: FlowContext): string => {
  const { clock } = ctx;
  return t.reserveTitle(
    nameWithin(ctx, READER_UI_SCREEN_LIMITS.maxTitleChars, t.reserveTitle('', clock).length),
    clock,
  );
};

/** First step: a duration and up to four free times, one chosen already. */
export function suggestionsScreen(ctx: FlowContext, options: BookingOptions): ReaderUiScreen {
  const { durationMinutes, presets, preselected, lastDay, shorterHelps } = options;
  const offers = options.suggestions.map(({ kind, start }) => ({ kind, start: toMinutes(start) }));
  const state: FlowState = { minutes: durationMinutes, offers, pick: Math.max(0, preselected) };
  return offersScreen(ctx, state, {
    presets,
    nothingUntil: dayText(lastDay, ctx.clock),
    needsApproval: options.settings.approvalRequired,
    shorterHelps,
  });
}

/** What the screen shows besides its state; kept in the state, so choosing another time needs no new search. */
interface OffersData {
  presets: number[];
  nothingUntil: string;
  /** A manager has to approve a booking here. */
  needsApproval: boolean;
  shorterHelps: boolean;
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
  const body: ReaderUiNode[] = [line(t.howLong(clock), { style: 'small' }), row(durations)];
  if (chosen) {
    const buttons = offers.map((offer, index) => offerButton(ctx, offer, minutes, index, index === pick));
    body.push(line(t.when(clock), { style: 'small' }));
    for (let i = 0; i < buttons.length; i += 2) body.push(row(buttons.slice(i, i + 2)));
    if (data.needsApproval) body.push(line(t.bookingNeedsApproval(clock), { style: 'small' }));
  } else {
    const lines = [line(t.nothingFree(durationText(minutes, clock), data.nothingUntil, clock))];
    if (data.shorterHelps) lines.push(line(t.tryShorter(clock)));
    body.push(panel('warning', lines));
  }
  const submit = data.needsApproval ? t.requestAt : t.reserveAt;
  const saved: OffersState = { ...state, data };
  return {
    key: 'suggestions',
    title: reserveTitle(ctx),
    body: column(body),
    ...(chosen && {
      actions: [
        button('other', t.otherTime(clock), { grow: 1 }),
        primary('reserve', submit(formatTime(fromMinutes(chosen.start), clock), clock), { grow: 2 }),
      ],
    }),
    state: saved,
  };
}

function offerButton(
  ctx: FlowContext,
  offer: { kind: Suggestion['kind']; start: number },
  minutes: number,
  index: number,
  selected: boolean,
) {
  const start = fromMinutes(offer.start);
  return button('offer', timeRange(start, plusMinutes(start, minutes), ctx.clock), {
    value: index,
    selected,
    caption: captionOf(ctx, offer.kind, start),
  });
}

function captionOf({ clock }: FlowContext, kind: Suggestion['kind'], start: Date): string {
  const day = localDateOf(start, clock.timeZone);
  if (compareLocalDates(day, todayOf(clock)) !== 0) return dayOrTomorrow(day, clock);
  return kind === 'next' ? t.nextFree(clock) : t.laterToday(clock);
}
