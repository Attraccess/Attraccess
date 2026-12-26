// Which results of earlier steps the settings of a node read. It only looks at how they are written, so it finds more
// than a run would read, never less.
import { ResourceFlowNodeType } from '@attraccess/application-models';
import { toPath } from 'lodash-es';

export interface DataRead {
  /** The first name of the data; null for all of it. */
  name: string | null;
  /** What is read of it; null for all of it, or when only the run knows. */
  field: string | null;
}

const IF_NODE: string = ResourceFlowNodeType.PROCESSING_IF;
const EXPRESSION = /\{\{\{?([\s\S]*?)\}\}/g;
/** Texts between quotes, but not a name in brackets. */
const QUOTED = /(?<!\[)(["'])(?:\\.|(?!\1)[^\\])*\1/g;
/** `a.b`, `a/b`, `a.[b c].d`, with what comes before it: `../`, `./`, `this.`, `@root.`. */
const PATH = /(?<![\w@.\]/-])(@?[A-Za-z_][\w-]*|\[[^\]]*\]|\.{1,2}(?![\w[]))((?:[./]+(?:\[[^\]]*\]|[\w-]+))*)/g;
const STEP = /\[([^\]]*)\]|[\w@-]+/g;
const ALL = new Set(['this', '@root', '.', '..']);
/** Inside them `this` is an entry of a list or a part of the data. */
const OPENS = /^\s*~?\s*#\s*(?:each|with)\b/;
const CLOSES = /^\s*~?\s*\/\s*(?:each|with)\b/;

const stepsOf = (path: string): string[] =>
  path === '.' || path === '..'
    ? [path]
    : [...path.matchAll(STEP)].map(([text, inBrackets]) => (inBrackets ?? text).replace(/^["']|["']$/g, ''));

function readOf(path: string, isInner: boolean): DataRead | null {
  const steps = stepsOf(path);
  const [first] = steps;
  if (ALL.has(first)) steps.shift();
  // `@index` and the like belong to a loop.
  else if (first?.startsWith('@')) return null;
  if (!steps.length) return isInner && first !== '@root' ? null : { name: null, field: null };
  return { name: steps[0], field: steps[1] ?? null };
}

function templateReads(text: string): DataRead[] {
  const reads: DataRead[] = [];
  let depth = 0;
  for (const [, expression] of text.matchAll(EXPRESSION)) {
    if (/^\s*~?\s*!/.test(expression)) continue;
    if (CLOSES.test(expression)) {
      depth = Math.max(0, depth - 1);
      continue;
    }
    // `lookup name "field"` reads the field, and `render "{{name}}"` what its text says.
    const known = expression.replace(/\blookup\s+(\S+)\s+(["'])([^"']+)\2/g, '$1.[$3]');
    for (const [path] of known.replace(QUOTED, ' ').matchAll(PATH)) {
      const read = readOf(path, depth > 0);
      if (read) reads.push(read);
    }
    if (OPENS.test(expression)) depth += 1;
  }
  return reads;
}

function textsOf(value: unknown): string[] {
  if (typeof value === 'string') return [value];
  if (typeof value !== 'object' || value === null) return [];
  return Object.values(value).flatMap(textsOf);
}

/** The places an If compares are paths, not templates. */
function comparedPaths(data: Record<string, unknown>): DataRead[] {
  const paths = [data.path, ...(data.comparisonValueIsPath ? [data.comparisonValue] : [])];
  return paths.flatMap((path) => {
    if (typeof path !== 'string') return [];
    const [name, field] = toPath(path);
    return name ? [{ name, field: field ?? null }] : [];
  });
}

export function dataReadsOf(type: string, data: unknown): DataRead[] {
  const compared = type === IF_NODE ? comparedPaths((data ?? {}) as Record<string, unknown>) : [];
  return [...compared, ...textsOf(data).flatMap(templateReads)];
}
