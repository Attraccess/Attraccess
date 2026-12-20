import type { PathSegment } from '../../../insertValue/templatePath';

/** The keys and values of an object, or the indexes and items of a list. */
export const runDataEntries = (value: object): Array<[PathSegment, unknown]> =>
  Array.isArray(value) ? value.map((item, index) => [index, item]) : Object.entries(value);
