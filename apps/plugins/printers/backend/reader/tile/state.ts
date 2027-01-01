// What the host keeps of the printer tile while it is open on a reader.
import type { Heater } from '../../../shared/filament/limits';
import type { MachineView } from '../../api/views';
import type { Lang } from '../texts';

export const PAGES = ['print', 'filament', 'edit', 'dry', 'heat', 'move'] as const;
export type Page = (typeof PAGES)[number];

/** The key of a page as the host knows it; the other screens have none of these. */
export const keyOf = (page: Page): string => `tile-${page}`;
export const pageOf = (key: string | null): Page | null => PAGES.find((page) => keyOf(page) === key) ?? null;

export interface TileState {
  /** The changer somebody switched to; else the one in use shows. */
  unit?: string;
  /** The spool that is edited, and what was chosen for it so far. */
  slot?: number;
  material?: string;
  color?: string;
  /** Page of the materials. */
  list?: number;
  /** The changer whose drying is set, and how. */
  changer?: number;
  celsius?: number;
  hours?: number;
  /** Temperatures asked for here that the printer may not report yet. */
  asked?: { at: number; to: Partial<Record<Heater, number>> };
  /** Somebody looked that nothing is in the way. Gone when the page is left. */
  clear?: boolean;
  /** When the printer took a command it does not show yet. */
  sentAt?: number;
  /** Why something did not work. */
  notice?: { text: string; at: number };
}

/** The printer reports what it was told a moment later. */
const SETTLES_WITHIN_MS = 6000;
const NOTICE_MS = 10_000;

export interface TileView {
  lang: Lang;
  view: MachineView;
  state: TileState;
}

const isYoung = (at: number | undefined, now: number, limit: number): boolean =>
  at !== undefined && now - at >= 0 && now - at < limit;

/** The state without what is over by now. */
export function settled(state: TileState, now: number): TileState {
  return {
    ...state,
    asked: isYoung(state.asked?.at, now, SETTLES_WITHIN_MS) ? state.asked : undefined,
    sentAt: isYoung(state.sentAt, now, SETTLES_WITHIN_MS) ? state.sentAt : undefined,
    notice: isYoung(state.notice?.at, now, NOTICE_MS) ? state.notice : undefined,
  };
}
