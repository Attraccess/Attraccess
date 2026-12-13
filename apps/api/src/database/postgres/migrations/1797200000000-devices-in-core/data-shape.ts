// What a run carries at one point of a flow, for one way to get there: where the data a template of the old version
// means is found in the new version. The new nodes keep the data and add their result under a label, while most old
// ones replaced the data, so the same name is found in different places.

/** A name of the data, as the old version meant it. */
export type Place =
  /** Still at the root. */
  | { kind: 'same' }
  /** There was no such name, and the new data has none at the root either. */
  | { kind: 'absent' }
  /** The result of a converted node holds it: as `data.<name>`, or `data` is the name itself (`whole`). */
  | { kind: 'at'; producer: string; whole: boolean }
  /** There was no such name, but the new data may have one at the root. `data.<name>` of the producer is empty too. */
  | { kind: 'hidden'; producer: string }
  | { kind: 'literal'; text: string }
  /** Nothing in the new data holds it any more. */
  | { kind: 'lost' };

/** Who the names without a place of their own belong to. `names` null: any name may be in that result. */
type Rest = 'root' | 'lost' | { producer: string; names: readonly string[] | null };

export interface Shape {
  rest: Rest;
  names: ReadonlyMap<string, Place>;
  /** Names at the root of the new data. */
  root: ReadonlySet<string>;
  /** The old data as a whole. */
  whole: Place;
  /** The converted nodes that ran after a producer: one with the same label replaced its result. */
  after: ReadonlyMap<string, ReadonlySet<string>>;
  /** Every converted node that ran. */
  ran: ReadonlySet<string>;
  /** Those that failed, so their result holds no data. */
  failed: ReadonlySet<string>;
}

const SAME: Place = { kind: 'same' };
const ABSENT: Place = { kind: 'absent' };
const LOST: Place = { kind: 'lost' };
/** The engine adds them to the data of every node. */
const ENGINE_NAMES = new Set(['resource', 'variables']);
export const FLOW_ERROR = 'flowError';

/** The data a trigger starts with, or a node that replaces all of it. */
export const freshShape = (names: readonly string[]): Shape => ({
  rest: 'root',
  names: new Map(),
  root: new Set(names),
  whole: SAME,
  after: new Map(),
  ran: new Set(),
  failed: new Set(),
});

export function placeOf(shape: Shape, name: string): Place {
  if (ENGINE_NAMES.has(name)) return SAME;
  const own = shape.names.get(name);
  if (own) return own;
  if (shape.rest === 'lost') return LOST;
  if (shape.rest === 'root') return shape.root.has(name) ? SAME : ABSENT;
  const { producer, names } = shape.rest;
  if (names === null || names.includes(name)) return { kind: 'at', producer, whole: false };
  return shape.root.has(name) ? { kind: 'hidden', producer } : ABSENT;
}

const mentions = (place: Place, producer: string): boolean =>
  (place.kind === 'at' || place.kind === 'hidden') && place.producer === producer;

/** A converted node ran and put its result under its label. The old data did not change by that. */
export function withResult(shape: Shape, producer: string, { failed }: { failed: boolean }): Shape {
  const keep = (place: Place): Place => (mentions(place, producer) ? LOST : place);
  const after = new Map([...shape.after].map(([earlier, later]) => [earlier, new Set([...later, producer])]));
  after.set(producer, new Set());
  const without = [...shape.failed].filter((node) => node !== producer);
  return {
    ...shape,
    rest: typeof shape.rest === 'object' && shape.rest.producer === producer ? 'lost' : shape.rest,
    names: new Map([...shape.names].map(([name, place]) => [name, keep(place)])),
    whole: shape.whole.kind === 'same' ? LOST : keep(shape.whole),
    after,
    ran: new Set([...shape.ran, producer]),
    failed: new Set(failed ? [...without, producer] : without),
  };
}

/** The old data was replaced by what the node got. */
export const withReplacedData = (shape: Shape, producer: string, names: readonly string[] | null): Shape => ({
  ...shape,
  rest: { producer, names },
  names: new Map(),
  whole: names === null ? { kind: 'at', producer, whole: true } : LOST,
});

/** One name got a value that the result of the node holds. */
export const withName = (shape: Shape, name: string, place: Place): Shape => ({
  ...shape,
  names: new Map([...shape.names, [name, place]]),
});

/** The old data got `name` at its root, and so does the new one. */
export const withRootName = (shape: Shape, name: string): Shape => ({
  ...withName(shape, name, SAME),
  root: new Set([...shape.root, name]),
  whole: shape.whole.kind === 'same' ? SAME : LOST,
});

/** The new version may have put an error into the data where the old one only logged it. */
export function mayReportError(shape: Shape, producer: string): Shape {
  const named =
    placeOf(shape, FLOW_ERROR).kind === 'absent' ? withName(shape, FLOW_ERROR, { kind: 'hidden', producer }) : shape;
  return { ...named, root: new Set([...shape.root, FLOW_ERROR]) };
}

/** It did put one there, so an earlier error is gone. */
export function withReportedError(shape: Shape, producer: string): Shape {
  const hadOne = placeOf(shape, FLOW_ERROR).kind === 'same';
  return mayReportError(hadOne ? withName(shape, FLOW_ERROR, LOST) : shape, producer);
}

/** `key`, a place below a root name, got a value: in the old data and, at the rewritten place, in the new one. */
export function withNestedValue(shape: Shape, root: string): Shape {
  const { kind } = placeOf(shape, root);
  if (kind === 'same' || kind === 'absent') return withRootName(shape, root);
  const changed = { ...shape, whole: LOST };
  return kind === 'at' ? changed : withName(changed, root, LOST);
}

const order = (names: Iterable<string>): string[] => [...names].sort();

/** Equal for shapes that find every name in the same place. */
export const shapeKey = ({ rest, names, root, whole }: Shape): string =>
  JSON.stringify([rest, order(root), whole, [...names].sort(([a], [b]) => (a < b ? -1 : 1))]);

const isSubset = (part: ReadonlySet<string>, all: ReadonlySet<string>): boolean => [...part].every((x) => all.has(x));

/** Two shapes of the same key as one that promises no more than either; `null` when `known` says it all already. */
export function mergeShapes(known: Shape, other: Shape): Shape | null {
  const producers = new Set([...known.after.keys(), ...other.after.keys()]);
  const union = (a: Iterable<string> = [], b: Iterable<string> = []) => new Set([...a, ...b]);
  const after = new Map([...producers].map((key) => [key, union(known.after.get(key), other.after.get(key))]));
  const ran = union(known.ran, other.ran);
  const failed = new Set([...known.failed].filter((node) => other.failed.has(node) || !other.ran.has(node)));
  for (const node of other.failed) if (!known.ran.has(node)) failed.add(node);
  const nothingNew =
    isSubset(ran, known.ran) &&
    isSubset(known.failed, failed) &&
    [...after].every(([key, later]) => known.after.has(key) && isSubset(later, known.after.get(key) ?? new Set()));
  return nothingNew ? null : { ...known, after, ran, failed };
}
