// Where a name is found at one node, for every way a run can get there.
import { placeOf, type Place, type Shape } from './data-shape';

export type Resolved =
  /** `apart`: the nodes that must not have the same label as the producer. */
  | { place: Place; apart: ReadonlySet<string> }
  /** Two meanings: the node that brings the data, or null for the data the run started with. */
  | { first: string | null; second: string | null };

export const isAmbiguous = (resolved: Resolved): resolved is Extract<Resolved, { first: unknown }> =>
  'first' in resolved;

const producerOf = (place: Place): string | null =>
  place.kind === 'at' || place.kind === 'hidden' ? place.producer : null;
const SAME: Place = { kind: 'same' };

/** The one place all shapes agree on. Where a name never was, an expression that finds nothing is as good. */
function agreed(places: readonly Place[]): Place | { first: Place; second: Place } {
  const meant = places.filter(({ kind }) => kind !== 'absent' && kind !== 'hidden');
  const other = meant.find((place) => JSON.stringify(place) !== JSON.stringify(meant[0]));
  if (other) return { first: meant[0], second: other };
  return meant[0] ?? places.find(({ kind }) => kind === 'hidden') ?? SAME;
}

/** Whether the producer's data could answer where the old data had no such name. */
const mayAnswer = (shape: Shape, producer: string): boolean => shape.ran.has(producer) && !shape.failed.has(producer);

function resolve(shapes: readonly Shape[], placeIn: (shape: Shape) => Place): Resolved {
  const places = shapes.map(placeIn);
  const found = agreed(places);
  if ('first' in found) return { first: producerOf(found.first), second: producerOf(found.second) };
  if (found.kind === 'lost') return { first: null, second: null };
  const hidden = places.find((place) => place.kind === 'hidden');
  // Reading the root would find something new there, or a number would appear from nowhere.
  if ((found.kind === 'same' || found.kind === 'literal') && hidden) return { first: null, second: producerOf(hidden) };
  if (found.kind === 'literal' && places.some(({ kind }) => kind === 'absent')) return { first: null, second: null };
  const producer = producerOf(found);
  if (producer === null) return { place: found, apart: new Set() };
  const apart = new Set<string>();
  for (const [index, shape] of shapes.entries()) {
    const isThere = producerOf(places[index]) === producer;
    if (!isThere && found.kind === 'at' && mayAnswer(shape, producer)) return { first: producer, second: null };
    const others = isThere ? (shape.after.get(producer) ?? []) : shape.ran;
    for (const node of others) if (node !== producer) apart.add(node);
  }
  return { place: found, apart };
}

export const resolveName = (shapes: readonly Shape[], name: string): Resolved =>
  resolve(shapes, (shape) => placeOf(shape, name));
export const resolveWhole = (shapes: readonly Shape[]): Resolved => resolve(shapes, ({ whole }) => whole);
