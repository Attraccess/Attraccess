import type { PathSegment } from '../../../insertValue/templatePath';

/** The tree shows at most this many keys or items of one object or list; the rest is counted. */
export const MAX_TREE_ENTRIES = 100;

/** The first `limit` keys and values of an object, or indexes and items of a list. */
export const runDataEntries = (value: object, limit = MAX_TREE_ENTRIES): Array<[PathSegment, unknown]> =>
  Array.isArray(value)
    ? value.slice(0, limit).map((item, index) => [index, item])
    : Object.entries(value).slice(0, limit);

/** How many keys an object, or items a list, has. */
export const runDataSize = (value: object): number => (Array.isArray(value) ? value.length : Object.keys(value).length);
