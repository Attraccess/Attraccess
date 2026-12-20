import { formatTemplatePath, type PathSegment } from './templatePath';

export interface InputLeaf {
  segments: PathSegment[];
  /** The path in template syntax. */
  path: string;
  value: string | number | boolean | null;
}

export interface FlattenOptions {
  /** Entries of an array that are listed; the rest are left out. */
  maxArrayItems?: number;
  maxDepth?: number;
  maxLeaves?: number;
}

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

/**
 * Every single value (text, number, yes/no, empty) in the data with its path, depth first in the order of the data.
 * Objects and arrays are walked into; keys that cannot be written as a path are left out.
 */
export function flattenInputData(input: unknown, options: FlattenOptions = {}): InputLeaf[] {
  const { maxArrayItems = 10, maxDepth = 8, maxLeaves = 500 } = options;
  const leaves: InputLeaf[] = [];

  const walk = (value: unknown, segments: PathSegment[]) => {
    if (leaves.length >= maxLeaves) return;
    if (value === null || ['string', 'number', 'boolean'].includes(typeof value)) {
      const path = formatTemplatePath(segments);
      if (path !== null && segments.length > 0) {
        leaves.push({ segments, path, value: value as InputLeaf['value'] });
      }
      return;
    }
    if (segments.length >= maxDepth) return;
    if (Array.isArray(value)) {
      value.slice(0, maxArrayItems).forEach((item, index) => walk(item, [...segments, index]));
    } else if (isRecord(value)) {
      for (const [key, item] of Object.entries(value)) walk(item, [...segments, key]);
    }
  };

  walk(input, []);
  return leaves;
}
