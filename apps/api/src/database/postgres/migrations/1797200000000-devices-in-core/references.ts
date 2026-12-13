// The names one node reads, checked against the data that reaches it, and rewritten to where the new version has them.
import { placeOf, type Place, type Shape } from './data-shape';
import { isConverted, type Data, type FlowNode } from './flows';
import {
  BILLING,
  fieldName,
  fieldsOf,
  HEALTH_SET,
  impliedNames,
  rootOfPath,
  withField,
  type Field,
} from './node-fields';
import { withWrite } from './node-outputs';
import type { Problem } from './problems';
import { isAmbiguous, resolveName, resolveWhole, type Resolved } from './resolve';
import { applyEdits, BrokenTemplateError } from './template';
import { findDataUses, type DataUse } from './template-uses';

export interface References {
  problems: Problem[];
  /** Producers whose result is read here, each with the nodes that need another label. */
  apart: Map<string, Set<string>>;
  /** Names of other data, which no label may have. */
  taken: Set<string>;
  /** Names a node reads by itself that were in an answer before and are not found any more. */
  lostNames: string[];
}

const SAMPLE_LABEL = 'device';
const isChanged = (shapes: readonly Shape[]): boolean => shapes.some(({ whole }) => whole.kind !== 'same');
const resolveUse = (shapes: readonly Shape[], { name }: DataUse): Resolved =>
  name === null ? resolveWhole(shapes) : resolveName(shapes, name);
const isMoved = ({ kind }: Place): boolean => kind === 'at' || kind === 'hidden';

/** A billing item takes its reference as it is written unless the data has one too. */
const isPlainText = ({ type }: FlowNode, shapes: readonly Shape[]): boolean =>
  type === BILLING && shapes.every((shape) => placeOf(shape, 'externalReference').kind === 'absent');

/** What the entries of a node find, one after another: templates read what came in, a write changes it for the next. */
class Writes {
  constructor(private shapes: readonly Shape[]) {}

  /** The data this field is about. */
  before({ kind, value }: Field): readonly Shape[] {
    const { shapes } = this;
    if (kind === 'write') this.shapes = shapes.map((shape) => withWrite(shape, value));
    return shapes;
  }
}

class Reader {
  readonly found: References = { problems: [], apart: new Map(), taken: new Set(), lostNames: [] };

  constructor(
    private readonly node: FlowNode,
    private readonly shapes: readonly Shape[],
  ) {}

  read(): References {
    const changed = isChanged(this.shapes);
    const writes = new Writes(this.shapes);
    for (const field of fieldsOf(this.node)) {
      if (field.kind === 'template') this.template(field, changed);
      else if (changed) this.path(field, writes.before(field));
    }
    if (changed) for (const name of impliedNames(this.node)) this.implied(name);
    return this.found;
  }

  private problem(field: Field | null, code: Problem['code'], details: Problem['details'], expression?: string): void {
    const at = { field: field && fieldName(field), expression: expression ?? field?.value ?? null };
    this.found.problems.push({ ...at, code, details });
  }

  private keep(resolved: Exclude<Resolved, { first: unknown }>, name: string | null): void {
    const { place, apart } = resolved;
    if (place.kind === 'at' || place.kind === 'hidden') {
      this.found.apart.set(place.producer, new Set([...(this.found.apart.get(place.producer) ?? []), ...apart]));
    } else if (name !== null) this.found.taken.add(name);
  }

  private template(field: Field, changed: boolean): void {
    if (isPlainText(this.node, this.shapes)) return;
    if (!changed && !isConverted(this.node)) return;
    try {
      const uses = findDataUses(field.value);
      if (changed) for (const use of uses) this.use(field, use);
    } catch (error) {
      if (!(error instanceof BrokenTemplateError)) throw error;
      this.problem(field, 'broken_template', { message: error.message });
    }
  }

  private use(field: Field, use: DataUse): void {
    const resolved = resolveUse(this.shapes, use);
    const { name, expression } = use;
    if (isAmbiguous(resolved) && name !== null)
      return this.problem(field, 'ambiguous_name', { name, ...resolved }, expression);
    if (isAmbiguous(resolved) || (use.dynamic && resolved.place.kind !== 'same'))
      return this.problem(field, 'dynamic_template', { name: expression }, expression);
    if (resolved.place.kind !== 'same' && use.edits(resolved.place, SAMPLE_LABEL) === null)
      return this.problem(field, 'dynamic_template', { name: expression }, expression);
    this.keep(resolved, name);
  }

  private path(field: Field, shapes: readonly Shape[]): void {
    const root = rootOfPath(field.value);
    if (!root) return;
    if (field.kind === 'write' && !root.nested) {
      this.found.taken.add(root.name);
      return;
    }
    // Hidden data was not written to: every entry of this node writes to the same new place as before.
    const before = resolveName(this.shapes, root.name);
    if (field.kind === 'write' && !isAmbiguous(before) && before.place.kind === 'hidden') {
      this.found.taken.add(root.name);
      return;
    }
    const resolved = resolveName(shapes, root.name);
    if (isAmbiguous(resolved)) return this.problem(field, 'ambiguous_name', { name: root.name, ...resolved });
    const isComparison = field.path[0] === 'comparisonValue';
    if (resolved.place.kind === 'literal' && !isComparison)
      return this.problem(field, 'no_replacement', { name: root.name });
    this.keep(resolved, root.name);
  }

  private implied(name: string): void {
    const resolved = resolveName(this.shapes, name);
    if (!isAmbiguous(resolved) && !isMoved(resolved.place)) {
      this.found.taken.add(name);
      return;
    }
    // Hardly any answer sets the health of a resource, and a request before this node is common: not worth a stop.
    if (this.node.type === HEALTH_SET && !isAmbiguous(resolved) && resolved.place.kind === 'at') {
      this.found.lostNames.push(name);
      return;
    }
    this.found.problems.push({ field: name, expression: null, code: 'answer_may_set_value', details: { name } });
  }
}

export const readReferences = (node: FlowNode, shapes: readonly Shape[]): References => new Reader(node, shapes).read();

export type Labels = ReadonlyMap<string, string>;

const labelOf = (place: Place, labels: Labels): string =>
  place.kind === 'at' || place.kind === 'hidden' ? (labels.get(place.producer) ?? SAMPLE_LABEL) : SAMPLE_LABEL;

/** A template without problems, reading the new places. */
export function rewriteTemplate(source: string, shapes: readonly Shape[], labels: Labels): string {
  if (!isChanged(shapes)) return source;
  const edits = findDataUses(source).flatMap((use) => {
    const resolved = resolveUse(shapes, use);
    if (isAmbiguous(resolved) || resolved.place.kind === 'same') return [];
    return use.edits(resolved.place, labelOf(resolved.place, labels)) ?? [];
  });
  return applyEdits(source, edits);
}

function rewritePath({ value, kind }: Field, shapes: readonly Shape[], labels: Labels): string {
  const root = rootOfPath(value);
  if (!root || (kind === 'write' && !root.nested)) return value;
  const resolved = resolveName(shapes, root.name);
  if (isAmbiguous(resolved)) return value;
  const { place } = resolved;
  if (place.kind !== 'at' && (place.kind !== 'hidden' || kind === 'write')) return value;
  const data = `${labelOf(place, labels)}.data`;
  if (place.kind === 'at' && place.whole) return `${data}${value.slice(root.written.length)}`;
  return value.startsWith('[') ? `${data}${value}` : `${data}.${value}`;
}

/** The settings of a node that stays, reading and writing the new places. */
export function rewriteNode(node: FlowNode, shapes: readonly Shape[], labels: Labels): Data {
  if (!isChanged(shapes)) return node.data;
  const writes = new Writes(shapes);
  return fieldsOf(node).reduce<Data>((data, field) => {
    if (field.kind === 'template') {
      if (isPlainText(node, shapes)) return data;
      return withField(data, field.path, rewriteTemplate(field.value, shapes, labels));
    }
    const root = rootOfPath(field.value);
    const resolved = root && resolveName(shapes, root.name);
    if (field.path[0] === 'comparisonValue' && resolved && !isAmbiguous(resolved) && resolved.place.kind === 'literal')
      return { ...data, comparisonValue: resolved.place.text, comparisonValueIsPath: false };
    return withField(data, field.path, rewritePath(field, writes.before(field), labels));
  }, node.data);
}
