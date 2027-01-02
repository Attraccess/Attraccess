// The parts the drawn pages are made of.
import {
  type ReaderUiCanvasBox,
  type ReaderUiCanvasColor,
  type ReaderUiCanvasShape,
  type ReaderUiSymbol,
} from '@attraccess/plugins-backend-sdk';

// The sizes of `READER_UI_CANVAS`. A host from before the canvas does not export it, and this file loads there too.
export const WIDTH = 456;
export const HEIGHT = 346;
export const GAP = 8;

export type Box = [x: number, y: number, width: number, height: number];
export type Shapes = ReaderUiCanvasShape[];

export const label = (box: Box, text: string, look: Partial<ReaderUiCanvasBox> = {}): ReaderUiCanvasBox => ({
  box,
  text,
  ...look,
});

/** A plain area. */
export const area = (box: Box, look: Omit<ReaderUiCanvasBox, 'box'>): ReaderUiCanvasBox => ({ box, ...look });

export interface Tap {
  id: string;
  value?: number;
  disabled?: boolean;
  /** The one that goes on, or the chosen one. */
  primary?: boolean;
  symbol?: ReaderUiSymbol;
  /** Lies on a bar, which has the colour of a button itself. */
  onBar?: boolean;
}

export const button = (box: Box, text: string | undefined, { primary, onBar, ...tap }: Tap): ReaderUiCanvasBox => ({
  box,
  text,
  fill: primary ? 'primary' : onBar ? 'border' : 'surface-secondary',
  color: primary ? 'on-primary' : 'text',
  ...tap,
});

/** Columns of the same width beside each other. */
export function columns(count: number, [x, y, width, height]: Box, gap = GAP): Box[] {
  const each = (width - gap * (count - 1)) / count;
  return Array.from({ length: count }, (_, at): Box => {
    const left = Math.round(x + at * (each + gap));
    return [left, y, Math.round(x + at * (each + gap) + each) - left, height];
  });
}

/** Minus, the value, plus. The value of a tap is the step. */
export function stepper(
  [x, y, width, height]: Box,
  text: string,
  { id, step, mayLess, mayMore }: { id: string; step: number; mayLess: boolean; mayMore: boolean },
): Shapes {
  const side = Math.min(64, Math.floor(width / 3));
  return [
    { box: [x, y, width, height], border: 'border' },
    {
      box: [x + 1, y + 1, side - 2, height - 2],
      fill: 'background',
      symbol: 'minus',
      id,
      value: -step,
      disabled: !mayLess,
    },
    label([x + side, y, width - 2 * side, height], text, { style: 'title' }),
    {
      box: [x + width - side + 1, y + 1, side - 2, height - 2],
      fill: 'background',
      symbol: 'plus',
      id,
      value: step,
      disabled: !mayMore,
    },
  ];
}

/** An icon of its own size in the middle of a box. */
export const icon = (x: number, y: number, size: number, symbol: ReaderUiSymbol, color?: ReaderUiCanvasColor) =>
  ({ box: [x, y, size, size], symbol, color }) satisfies ReaderUiCanvasBox;

/** A spot of filament colour. The edge keeps black visible on the dark page. */
export const dot = (x: number, y: number, size: number, color: string | null): ReaderUiCanvasBox => ({
  box: [x, y, size, size],
  radius: Math.floor(size / 2),
  fill: colorOf(color),
  border: 'muted',
});

/** What is not known is grey. */
export const colorOf = (color: string | null): ReaderUiCanvasColor =>
  color && /^#[0-9a-f]{6}$/i.test(color) ? (color as `#${string}`) : 'muted';
