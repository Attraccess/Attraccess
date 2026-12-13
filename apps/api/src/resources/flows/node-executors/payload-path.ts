import { toPath } from 'lodash-es';

/** Anything else is one name, whatever is in it. */
const HAS_PARTS = /\.|\[(?:[^[\]]*\]|["'])/;
/** The first name of a path as it is written, with the dot after it. */
const FIRST_NAME = /^(?:\[(?:"[^"]*"|'[^']*'|[^\]]*)\]|[^.[\]]*)\.?/;

/**
 * The names a path stands for in this data. A field can have dots in its name, such as `ENERGY.Power` or the meter
 * reading `1-0:1.8.0`: wherever the rest of the path is the name of a field, that field is meant. Use the result with
 * `get` and `set` of lodash, which know such names only at the root.
 */
export function payloadPath(data: unknown, path: string): string[] {
  if (!HAS_PARTS.test(path)) return [path];
  const names = toPath(path);
  let value = data;
  let rest = path;
  for (const [index, name] of names.entries()) {
    if (value === undefined || value === null) return names;
    if (rest in Object(value)) return [...names.slice(0, index), rest];
    value = (value as Record<string, unknown>)[name];
    rest = rest.replace(FIRST_NAME, '');
  }
  return names;
}
