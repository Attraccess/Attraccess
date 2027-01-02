/**
 * A drawn page on a reader: the plugin measures it, the reader draws the shapes in their order and reports the one a
 * finger taps. For what the other components cannot show, such as the spools of a printer and where they lead. Mirrored
 * by the firmware in `display/ui/ui_screen_schema.hpp` and `ui_canvas_parse.cpp`.
 */
import type { ReaderUiScreenTextStyle } from './reader-ui-screen';

/** The area of a canvas: the whole space between the header and the tabs of a screen. */
export const READER_UI_CANVAS = { width: 456, height: 346, maxShapes: 72, maxLinePoints: 4 } as const;

/** Colours of the reader's theme. */
export const READER_UI_CANVAS_COLORS = [
  'background',
  'surface',
  'surface-secondary',
  'border',
  'text',
  'muted',
  'primary',
  'primary-soft',
  'on-primary',
  'on-primary-soft',
  'success',
  'success-soft',
  'warning',
  'warning-soft',
  'danger',
  'danger-soft',
] as const;
/** A theme colour, or one of its own as `#rrggbb`. */
export type ReaderUiCanvasColor = (typeof READER_UI_CANVAS_COLORS)[number] | `#${string}`;

export const READER_UI_SYMBOLS = [
  'print',
  'filament',
  'heat',
  'move',
  'light',
  'home',
  'pencil',
  'drop',
  'nozzle',
  'bed',
  'up',
  'down',
  'plus',
  'minus',
  'refresh',
  'back',
  'check',
  'warning',
  'spool',
  'spool-empty',
] as const;
/**
 * `spool` is drawn 54 pixels wide and high in the middle of its box, with filament in `color` and wound as thick as
 * `level` says.
 */
export type ReaderUiSymbol = (typeof READER_UI_SYMBOLS)[number];

export const READER_UI_CANVAS_ALIGN = ['center', 'left', 'right'] as const;
export type ReaderUiCanvasAlign = (typeof READER_UI_CANVAS_ALIGN)[number];

/** What a shape with an `id` does: a tap calls `onAction` with `id` and `value`. Make it at least 44 pixels wide and high. */
interface Tappable {
  id?: string;
  value?: number;
  /** Drawn faintly and not tappable. */
  disabled?: boolean;
}

/** A rectangle with any of ground, edge, symbol and text. Without a ground a symbol fills its box, else it is 24 pixels. */
export interface ReaderUiCanvasBox extends Tappable {
  /** Left, top, width and height. */
  box: [number, number, number, number];
  fill?: ReaderUiCanvasColor;
  border?: ReaderUiCanvasColor;
  /** Default 1. */
  borderWidth?: number;
  /** Default 6. */
  radius?: number;
  /** In the middle of the height. Takes the largest font that fits, from `style` down, and ends in dots after that. */
  text?: string;
  /** Default `body`. */
  style?: ReaderUiScreenTextStyle;
  /** Default `center`. */
  align?: ReaderUiCanvasAlign;
  /** On several lines. */
  wrap?: boolean;
  /** Of text and symbol, default `text`. */
  color?: ReaderUiCanvasColor;
  /** Left of the text, or in the middle without one. */
  symbol?: ReaderUiSymbol;
  /** How full a `spool` is, in percent. */
  level?: number;
}

/** A line through two to four points, given as x and y in turn. */
export interface ReaderUiCanvasLine {
  line: number[];
  color?: ReaderUiCanvasColor;
  /** Default 1. */
  width?: number;
}

/** A part of a ring. */
export interface ReaderUiCanvasSector extends Tappable {
  /** Centre x and y, inner and outer radius, start and end in degrees, clockwise from the right. */
  sector: [number, number, number, number, number, number];
  fill?: ReaderUiCanvasColor;
}

export type ReaderUiCanvasShape = ReaderUiCanvasBox | ReaderUiCanvasLine | ReaderUiCanvasSector;

/** The whole `body` of a screen with tabs, see `supportsReaderTabs`. Later shapes lie over earlier ones. */
export interface ReaderUiCanvasNode {
  t: 'canvas';
  shapes: ReaderUiCanvasShape[];
}

/** A shape on its way to the reader, with what is not set left out. Colours, styles and alignments are indexes. */
export interface ReaderUiWireShape {
  b?: number[];
  l?: number[];
  a?: number[];
  f?: number | string;
  e?: number | string;
  g?: number;
  r?: number;
  x?: string;
  z?: number;
  h?: number;
  m?: 1;
  c?: number | string;
  y?: ReaderUiSymbol;
  n?: number;
  i?: string;
  v?: number;
  d?: 1;
}

export interface ReaderUiWireCanvasNode {
  t: 'canvas';
  s: ReaderUiWireShape[];
}
