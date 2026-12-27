import { CustomDeviceKeySchema } from '@attraccess/application-models';
import type { DraftAction, DraftArgument } from './draft';
import { without } from './replaced';

const INSERTED = /\{\{\s*args\.([a-zA-Z][a-zA-Z0-9_-]*)\s*\}\}/g;

/** What is written into an action where the value of the argument belongs. */
export const placeholderOf = (key: string): string => `{{args.${key}}}`;

/** The key the request uses for an input. It stays behind while the typed key is empty, invalid or a sibling's. */
export const placedKeyOf = (input: DraftArgument): string => input.placedKey ?? input.key;

/** Rewrites each text of a request that may hold an input; each kind of device knows its own texts. */
export type RequestRewriter<Request> = (request: Request, rewrite: (text: string) => string) => Request;

/**
 * Those of `wanting` whose key the request is free to take. An input stays behind while one that stays has its key in
 * the request; those holding each other's key move together.
 */
function freeToMove(inputs: DraftArgument[], wanting: DraftArgument[]): DraftArgument[] {
  const free = wanting.filter((input) =>
    inputs.every((other) => other === input || wanting.includes(other) || placedKeyOf(other) !== input.key),
  );
  return free.length === wanting.length ? free : freeToMove(inputs, free);
}

/**
 * Writes each key that can be used by now where the request still has the input's earlier one. Call it once a name or
 * key has been typed, not per keystroke: a key that is only passed through would take over its placeholders.
 */
export function withPlacedKeys<Request>(
  action: DraftAction<Request>,
  rewritten: RequestRewriter<Request>,
): DraftAction<Request> {
  const { arguments: inputs } = action;
  const moving = freeToMove(
    inputs,
    inputs.filter(
      (input) =>
        input.key !== placedKeyOf(input) &&
        CustomDeviceKeySchema.safeParse(input.key).success &&
        inputs.every((other) => other === input || other.key !== input.key),
    ),
  );
  if (!moving.length) return action;

  // All in one pass, so that swapped keys do not end up on the same placeholder.
  const moved = new Map(moving.map((input) => [placedKeyOf(input), input.key]));
  const rewrite = (text: string) =>
    text.replace(INSERTED, (placeholder, key: string) => {
      const next = moved.get(key);
      return next === undefined ? placeholder : placeholderOf(next);
    });
  return {
    ...action,
    arguments: inputs.map((input) => (moving.includes(input) ? { ...input, placedKey: input.key } : input)),
    request: rewritten(action.request, rewrite),
  };
}

/** The action with one argument changed. The request keeps the old key until `withPlacedKeys`. */
export function withArgument<Request>(action: DraftAction<Request>, argument: DraftArgument): DraftAction<Request> {
  const changed = action.arguments.map((item) =>
    item.uid !== argument.uid
      ? item
      : // Remember what the request has before the key moves away from it.
        { ...argument, ...(argument.key === item.key ? {} : { placedKey: placedKeyOf(item) }) },
  );
  return { ...action, arguments: changed };
}

/** The action without one argument, which may free the key a sibling waits for. */
export function withoutArgument<Request>(
  action: DraftAction<Request>,
  uid: string,
  rewritten: RequestRewriter<Request>,
): DraftAction<Request> {
  return withPlacedKeys({ ...action, arguments: without(action.arguments, uid) }, rewritten);
}
