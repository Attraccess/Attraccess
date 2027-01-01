import {
  READER_UI_CANVAS,
  READER_UI_CANVAS_ALIGN,
  READER_UI_CANVAS_COLORS,
  READER_UI_SCREEN_LIMITS,
  READER_UI_SCREEN_TEXT_STYLES,
  READER_UI_SYMBOLS,
  type ReaderUiWireCanvasNode,
  type ReaderUiWireShape,
} from '@attraccess/plugins-backend-sdk';
import { ID_RE, Reject, checkEnum, checkInt, compact, sanitizeUiText } from './reader-ui.checks';

type Json = Record<string, unknown>;

const isRecord = (value: unknown): value is Json =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

/** The position of a known name; anything else stays as it is, and the validator refuses it. */
const indexIn =
  (names: readonly string[]) =>
  (value: unknown): unknown => {
    const index = names.indexOf(value as string);
    return index < 0 ? value : index;
  };
const same = (value: unknown): unknown => value;
const flag = (value: unknown): unknown => (value === true ? 1 : value === false ? undefined : value);
const color = indexIn(READER_UI_CANVAS_COLORS);

/** A screen of shapes would not fit into a message with its keys written out. */
const PACKED: Record<string, [key: keyof ReaderUiWireShape, pack: (value: unknown) => unknown]> = {
  box: ['b', same],
  line: ['l', same],
  sector: ['a', same],
  fill: ['f', color],
  border: ['e', color],
  borderWidth: ['g', same],
  width: ['g', same],
  radius: ['r', same],
  text: ['x', same],
  style: ['z', indexIn(READER_UI_SCREEN_TEXT_STYLES)],
  align: ['h', indexIn(READER_UI_CANVAS_ALIGN)],
  wrap: ['m', flag],
  color: ['c', color],
  symbol: ['y', same],
  level: ['n', same],
  id: ['i', same],
  value: ['v', same],
  disabled: ['d', flag],
};

function packShape(shape: unknown): unknown {
  if (!isRecord(shape)) return shape;
  const packed = Object.entries(shape).flatMap(([name, value]) => {
    const known = Object.hasOwn(PACKED, name) ? PACKED[name] : undefined;
    return known ? [[known[0], known[1](value)]] : [];
  });
  return compact(Object.fromEntries(packed));
}

/** Plugin form of a canvas to wire form. Nothing is checked here, see {@link canvasNode}. */
export function packCanvas({ shapes }: Json): Json {
  // One more than allowed is enough for the validator to refuse it.
  const some = Array.isArray(shapes) ? shapes.slice(0, READER_UI_CANVAS.maxShapes + 1) : shapes;
  return { t: 'canvas', s: Array.isArray(some) ? some.map(packShape) : some };
}

const MAX_NUMBER = 480;
const HEX = /^#[0-9a-f]{6}$/i;

function numbers(value: unknown, min: number, max: number): number[] | undefined {
  if (value === undefined) return undefined;
  if (!Array.isArray(value) || value.length < min || value.length > max) throw new Reject('invalid-shape');
  return value.map((item) => {
    const checked = checkInt(item, 0, MAX_NUMBER);
    if (checked === undefined) throw new Reject('invalid-shape');
    return checked;
  });
}

/** Exactly one of the three. */
function geometry(shape: Json): Pick<ReaderUiWireShape, 'b' | 'l' | 'a'> {
  const b = numbers(shape['b'], 4, 4);
  const l = numbers(shape['l'], 4, READER_UI_CANVAS.maxLinePoints * 2);
  const a = numbers(shape['a'], 6, 6);
  if ([b, l, a].filter(Boolean).length !== 1 || (l && l.length % 2) || (a && a[2] >= a[3]))
    throw new Reject('invalid-shape');
  return { b, l, a };
}

function paint(value: unknown): number | string | undefined {
  if (value === undefined) return undefined;
  if (typeof value === 'string' && HEX.test(value)) return value;
  if (Number.isInteger(value) && (value as number) >= 0 && (value as number) < READER_UI_CANVAS_COLORS.length)
    return value as number;
  throw new Reject('bad-enum');
}

/** A drawn page is a page of the plugin with its title, so the words for the state of the machine are fine on it. */
function text(value: unknown): string | undefined {
  if (value === undefined) return undefined;
  if (typeof value !== 'string') throw new Reject('invalid-shape');
  const clean = sanitizeUiText(value);
  if (Array.from(clean).length > READER_UI_SCREEN_LIMITS.maxTextChars) throw new Reject('text-too-long');
  return clean;
}

/** Ids of the host start with an underscore. */
export function tapId(value: unknown): string {
  if (typeof value !== 'string' || !ID_RE.test(value) || value.startsWith('_')) throw new Reject('bad-id');
  return value;
}

function shapeOf(raw: unknown): ReaderUiWireShape {
  if (!isRecord(raw)) throw new Reject('invalid-shape');
  const { maxValue } = READER_UI_SCREEN_LIMITS;
  return compact({
    ...geometry(raw),
    f: paint(raw['f']),
    e: paint(raw['e']),
    g: checkInt(raw['g'], 1, 40),
    r: checkInt(raw['r'], 0, 255),
    x: text(raw['x']),
    z: checkInt(raw['z'], 0, READER_UI_SCREEN_TEXT_STYLES.length - 1),
    h: checkInt(raw['h'], 0, READER_UI_CANVAS_ALIGN.length - 1),
    m: checkInt(raw['m'], 0, 1),
    c: paint(raw['c']),
    y: checkEnum(raw['y'], READER_UI_SYMBOLS),
    n: checkInt(raw['n'], 0, 100),
    i: raw['i'] === undefined ? undefined : tapId(raw['i']),
    v: checkInt(raw['v'], -maxValue, maxValue),
    d: checkInt(raw['d'], 0, 1),
  }) as ReaderUiWireShape;
}

/** Checks and sanitizes a canvas in wire form. Throws {@link Reject}. */
export function canvasNode({ s: shapes }: Json): ReaderUiWireCanvasNode {
  if (!Array.isArray(shapes) || shapes.length === 0) throw new Reject('invalid-shape');
  if (shapes.length > READER_UI_CANVAS.maxShapes) throw new Reject('too-many-nodes');
  return { t: 'canvas', s: shapes.map(shapeOf) };
}
