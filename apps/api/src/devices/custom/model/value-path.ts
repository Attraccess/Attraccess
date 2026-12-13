// A place in a JSON text: `ENERGY.Power`, `sensors[0].value`, `["a name.with dots"].x`.

const STEP = /\[(\d+)\]|\[(?:"([^"]*)"|'([^']*)')\]|([^.[\]]+)/y;

/** The keys and indexes of a path; null when it is not one. An empty path is the whole text. */
export function pathSteps(path: string): (string | number)[] | null {
  const steps: (string | number)[] = [];
  let at = 0;
  while (at < path.length) {
    const dot = path[at] === '.';
    if (dot) at += 1;
    STEP.lastIndex = at;
    const match = STEP.exec(path);
    // A name follows a dot or stands first; brackets need none.
    if (!match || (match[4] === undefined ? dot : !dot && steps.length > 0)) return null;
    steps.push(match[1] === undefined ? (match[2] ?? match[3] ?? match[4]) : Number(match[1]));
    at = STEP.lastIndex;
  }
  return steps;
}

export type Found = { value: unknown } | { reason: 'not_json' | 'value_missing' };

const stepInto = (value: unknown, step: string | number): unknown => {
  if (typeof value !== 'object' || value === null) return undefined;
  // `items.0` is the same place as `items[0]`.
  return Object.hasOwn(value, step) ? (value as Record<string | number, unknown>)[step] : undefined;
};

/** What stands at a path of a text; the text itself without a path. */
export function valueAt(text: string, path: string | null): Found {
  if (!path) return { value: text };
  let value: unknown;
  try {
    value = JSON.parse(text);
  } catch {
    return { reason: 'not_json' };
  }
  const steps = pathSteps(path);
  for (const step of steps ?? []) value = stepInto(value, step);
  return steps === null || value === undefined || value === null ? { reason: 'value_missing' } : { value };
}

/** A found value as the text it is compared with. */
export const textOf = (value: unknown): string => (typeof value === 'string' ? value : JSON.stringify(value));
