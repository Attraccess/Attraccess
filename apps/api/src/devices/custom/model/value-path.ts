// A place in a JSON text: `ENERGY.Power`, `sensors[0].value`, `["a name.with dots"].x`.
import { nestsTooDeep } from '../../../mqtt/mqtt-payload';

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

/** A text a device sent. It is parsed when somebody first looks into it, and only once. */
export class DeviceText {
  /** `known`: what it says, when it was parsed before. */
  constructor(
    readonly text: string,
    private known: Found | null = null,
  ) {}

  get json(): Found {
    return (this.known ??= parsed(this.text));
  }
}

function parsed(text: string): Found {
  try {
    return { value: JSON.parse(text) };
  } catch {
    return { reason: 'not_json' };
  }
}

/** What stands at a path of a text; the text itself without a path. */
export function valueAt(given: string | DeviceText, path: string | null): Found {
  const source = typeof given === 'string' ? new DeviceText(given) : given;
  if (!path) return { value: source.text };
  const found = source.json;
  if ('reason' in found) return found;
  const steps = pathSteps(path);
  let { value } = found;
  for (const step of steps ?? []) value = stepInto(value, step);
  return steps === null || value === undefined || value === null ? { reason: 'value_missing' } : { value };
}

/** A found value as the text it is compared with; null for JSON that nests too deep to be written again. */
export function textOf(value: unknown): string | null {
  if (typeof value === 'string') return value;
  return nestsTooDeep(value) ? null : JSON.stringify(value);
}
