export interface DataText {
  /** Such as `entries[0].value`. */
  field: string;
  text: string;
}

const pathTo = (path: string, key: string, isIndex: boolean): string =>
  isIndex ? `${path}[${key}]` : path ? `${path}.${key}` : key;

/** Every text in the settings of a node, wherever it is. */
export function textsOf(value: unknown, path = ''): DataText[] {
  if (typeof value === 'string') return [{ field: path, text: value }];
  if (typeof value !== 'object' || value === null) return [];
  return Object.entries(value).flatMap(([key, child]) => textsOf(child, pathTo(path, key, Array.isArray(value))));
}
