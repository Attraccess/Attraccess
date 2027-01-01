/**
 * Plugin screens and buttons on readers with a touch display (screen contract v2).
 *
 * The server decides what a screen shows; the reader only draws it and reports taps. A plugin gets a tap through
 * `ReaderUiProvider.onAction` and answers with the next screen. The host checks every tap before the plugin sees it:
 * the card is still signed in, the resource belongs to the reader, the button was really on that screen, and the tap
 * was not handled before. The plugin must still check the user's permissions and the ownership of its own records.
 *
 * The firmware mirrors the constants in `display/ui/ui_screen_schema.hpp`; a Jest parity test keeps both in sync.
 */

import type { ReaderUiCanvasNode, ReaderUiSymbol } from './reader-ui-canvas';
import type { ReaderUiButtonNode, ReaderUiCapabilities, ReaderUiNode, ReaderUiTone } from './reader-ui';

/** 2 added {@link ReaderUiTabs tabs} with their header, the canvas and `refreshScreen`, see {@link supportsReaderTabs}. */
export const READER_UI_SCREEN_VERSION = 2;

export type ReaderUiButtonVariant = 'primary' | 'secondary' | 'danger' | 'auto';
/**
 * `auto`: on the resource page of readers with firmware before 2.28.0 primary while the page offers no start or stop
 * button of its own, otherwise secondary. Newer readers show every button there as a tile, none as loud as the main action.
 */
export const READER_UI_BUTTON_VARIANTS: readonly ReaderUiButtonVariant[] = ['primary', 'secondary', 'danger', 'auto'];
export type ReaderUiButtonIcon = 'previous' | 'next' | 'calendar';
export const READER_UI_BUTTON_ICONS: readonly ReaderUiButtonIcon[] = ['previous', 'next', 'calendar'];
/** Text styles for screens, on top of `title`, `body` and `small`. */
export const READER_UI_SCREEN_TEXT_STYLES = ['title', 'body', 'small', 'large', 'display'] as const;
export type ReaderUiScreenTextStyle = (typeof READER_UI_SCREEN_TEXT_STYLES)[number];

export const READER_UI_TIMELINE_KINDS = ['free', 'reserved', 'maintenance', 'unavailable', 'own'] as const;
export type ReaderUiTimelineKind = (typeof READER_UI_TIMELINE_KINDS)[number];
/** One character per kind in `cells` of the wire form. */
export const READER_UI_TIMELINE_CELLS: Record<ReaderUiTimelineKind, string> = {
  free: 'f',
  reserved: 'r',
  maintenance: 'm',
  unavailable: 'x',
  own: 'o',
};
export const READER_UI_TIMELINE_LEGEND = ['free', 'reserved', 'maintenance', 'own', 'selected', 'previous'] as const;
export type ReaderUiTimelineLegend = (typeof READER_UI_TIMELINE_LEGEND)[number];
/** What sliding a finger along a timeline does: `move` the whole chosen time, or only its `end`. */
export const READER_UI_TIMELINE_DRAG = ['move', 'end'] as const;
export type ReaderUiTimelineDrag = (typeof READER_UI_TIMELINE_DRAG)[number];

/** Marks of a calendar day: `-` cannot be chosen, `m` mostly free, `s` some times left. */
export const READER_UI_CALENDAR_MARKS = '-ms';

/** One month as a single component. A tap sends the button id and the day of the month as `value`. */
export interface ReaderUiCalendarNode {
  t: 'calendar';
  id: string;
  /** Empty cells before day 1 (0 = the month starts on the first weekday column). */
  lead: number;
  /** One mark per day of the month, see {@link READER_UI_CALENDAR_MARKS}. */
  days: string;
  /** Day of the month to ring, when today is in this month. */
  today?: number;
  /** Day of the month to fill, when the chosen day is in this month. */
  selected?: number;
  /** Seven column headers, at most 3 characters each. */
  weekdays: string[];
  legend: { mostly: string; some: string; today: string; unavailable: string };
}

/**
 * One day as a bar. A tap sends the id and the tapped minute, counted from the start of the bar, as `value`. With
 * `drag`, a finger can also slide along the bar: the reader shows the chosen time under the finger while it slides and
 * sends the minute under the finger once, when it lets go (`0` to `spanMinutes`). Readers without slide support ignore
 * `drag` and keep the taps.
 */
export interface ReaderUiTimelineNode {
  t: 'timeline';
  id: string;
  /** Length of the bar in minutes. */
  spanMinutes: number;
  /** Equal slices of the bar, one character each, see {@link READER_UI_TIMELINE_CELLS}. */
  cells: string;
  /** The chosen time, in minutes from the start of the bar (may be cut off at the ends). */
  selected?: [number, number];
  /** The time a change replaces, drawn dashed. */
  previous?: [number, number];
  /**
   * Lets a finger slide along the bar, see {@link READER_UI_TIMELINE_DRAG}. `move` keeps the length of `selected` with
   * its middle under the finger; `end` keeps its start and moves the end. Left out: taps only.
   */
  drag?: ReaderUiTimelineDrag;
  ticks: { at: number; label: string }[];
  legend: { kind: ReaderUiTimelineLegend; label: string }[];
}

export type ReaderUiScreenOnlyNode = ReaderUiCalendarNode | ReaderUiTimelineNode | ReaderUiCanvasNode;

export const READER_UI_SCREEN_LIMITS = {
  /** Nodes of `body` plus the `actions`. */
  maxNodes: 32,
  maxActions: 2,
  maxTitleChars: 40,
  maxTextChars: 160,
  maxButtonChars: 48,
  /** Widest `w` of a button: the content width of the screen. */
  maxButtonWidth: 440,
  maxWeekdayChars: 3,
  maxTickChars: 8,
  maxTimelineCells: 288,
  maxTimelineMinutes: 1500,
  maxTimelineTicks: 7,
  maxTimelineLegend: 5,
  /** Highest `value` of a button. */
  maxValue: 2_147_483_647,
  /** UTF-8 bytes of a screen for readers with {@link supportsReaderTabs}, with what the host adds. */
  maxTabsPayloadBytes: 3584,
  maxTabs: 4,
  maxTabChars: 12,
  maxStatusChars: 20,
  /** Plugin state kept by the host for an open screen, as JSON. */
  maxStateBytes: 4096,
} as const;

export const READER_UI_SCREEN_TIMING = {
  /** The host waits this long for `onAction`. */
  actionTimeoutMs: 4000,
  /** The reader unlocks and says so when no answer arrived. */
  readerAnswerTimeoutMs: 6000,
  /** Flood protection per reader: at most this many taps per window. */
  maxActionsPerWindow: 40,
  actionWindowMs: 10_000,
  /** How often the host asks for the open screen again, see `ReaderUiProvider.refreshScreen`. */
  refreshMs: 1500,
} as const;

/** Why a screen closed: told by the host (`UI_SCREEN_CLOSE`). */
export const READER_UI_SCREEN_CLOSE_REASONS = ['done', 'error', 'expired', 'plugin-off'] as const;
export type ReaderUiScreenCloseReason = (typeof READER_UI_SCREEN_CLOSE_REASONS)[number];
/** Why a screen closed: told by the reader (`UI_SCREEN_DISMISSED`). `replaced`: a core screen took over. */
export const READER_UI_SCREEN_DISMISS_REASONS = [
  'back',
  'replaced',
  'timeout',
  'signed-out',
  'unrenderable',
  'no-answer',
] as const;
export type ReaderUiScreenDismissReason = (typeof READER_UI_SCREEN_DISMISS_REASONS)[number];

/** Action ids of the host start with an underscore; plugins may not use them. */
export const READER_UI_BACK_ACTION = '_back';

/** One of the pages a screen belongs to. A tap calls `onAction` with its `id`. */
export interface ReaderUiTab {
  id: string;
  /** At most 12 characters. */
  text: string;
  symbol: ReaderUiSymbol;
  /** The open one. */
  selected?: boolean;
  /** A dot: somebody has to look at this page. */
  attention?: boolean;
}

/** The frame of a screen with tabs, only on readers with {@link supportsReaderTabs}. */
export interface ReaderUiTabs {
  /** One to four tabs at the bottom edge, in place of `actions`. They stay in the same place on every screen. */
  tabs: ReaderUiTab[];
  /** Small text beside the title, at most 20 characters. */
  status?: { text: string; tone?: ReaderUiTone };
  /** One button with a symbol in the header, such as the light of a machine. */
  headerButton?: { id: string; symbol: ReaderUiSymbol; selected?: boolean };
}

/** What a plugin wants the reader to show. The host draws the header with Back, the title and the sign-in time. */
export interface ReaderUiScreen extends Partial<ReaderUiTabs> {
  /** Plugin-local name of the screen, passed back with every tap on it. */
  key: string;
  title: string;
  body: ReaderUiNode;
  /** One row of buttons at the bottom of the screen. */
  actions?: ReaderUiButtonNode[];
  /**
   * `action`: Back calls `onAction` with {@link READER_UI_BACK_ACTION}, so the plugin shows its previous screen.
   * `close` (default): Back closes the screen on the reader.
   */
  back?: 'action' | 'close';
  /**
   * Plain JSON the host keeps while the screen is open and passes back with the next tap. It never goes to the reader,
   * so it cannot be forged, and it is gone when the screen closes.
   */
  state?: unknown;
}

export interface ReaderUiActionContext {
  readerId: number;
  resourceId: number;
  /** The signed-in card user. */
  userId: number;
  capabilities: ReaderUiCapabilities;
  language: 'en' | 'de';
  /** The tapped button or component, or {@link READER_UI_BACK_ACTION}. */
  actionId: string;
  /** `value` of the button, the day of a calendar or the minute of a timeline. */
  value?: number;
  /** The open screen, unset for a tap on a slot button. */
  screen?: { key: string; state: unknown };
  now: Date;
}

/** Asks for the open screen again. The rights may have changed since it was opened. */
export type ReaderUiRefreshContext = Omit<ReaderUiActionContext, 'actionId' | 'value' | 'screen'> & {
  screen: { key: string; state: unknown };
};

/** `screen` shows or replaces the plugin's screen; `close` returns to the resource page, with an optional notice. */
export type ReaderUiActionResult =
  { screen: ReaderUiScreen } | { close: true; notice?: { text: string; tone?: ReaderUiTone } };

/** Whether the reader can show plugin screens and buttons. Older firmware and readers without a screen cannot. */
export function supportsReaderScreens(capabilities: ReaderUiCapabilities | null): boolean {
  return (capabilities?.screens?.version ?? 0) >= 1 && capabilities?.input.touch === true;
}

/** Whether the reader can show screens with tabs and a canvas and takes a refreshed screen (firmware 2.33.0 and later). */
export function supportsReaderTabs(capabilities: ReaderUiCapabilities | null): boolean {
  return supportsReaderScreens(capabilities) && (capabilities?.screens?.version ?? 0) >= 2;
}
