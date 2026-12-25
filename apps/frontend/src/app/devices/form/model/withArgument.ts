import type { DraftAction, DraftArgument } from './draft';

const INSERTED = /\{\{\s*args\.([a-zA-Z][a-zA-Z0-9_-]*)\s*\}\}/g;
const USABLE_KEY = /^[a-zA-Z][a-zA-Z0-9_-]*$/;

/** What is written into an action where the value of the argument belongs. */
export const placeholderOf = (key: string): string => `{{args.${key}}}`;

/** The key the request uses for an input. It stays behind while the typed key is empty, invalid or a sibling's. */
export const placedKeyOf = (input: DraftArgument): string => input.placedKey ?? input.key;

/** Rewrites each text of a request that may hold an input; each kind of device knows its own texts. */
export type RequestRewriter<Request> = (request: Request, rewrite: (text: string) => string) => Request;

/** Writes each key that can be used by now where the request still has the input's earlier one. */
function withPlacedKeys<Request>(
  action: DraftAction<Request>,
  rewritten: RequestRewriter<Request>,
): DraftAction<Request> {
  const waiting = action.arguments.find((input) => {
    const { uid, key } = input;
    if (key === placedKeyOf(input) || !USABLE_KEY.test(key)) return false;
    return action.arguments.every((other) => other.uid === uid || (other.key !== key && placedKeyOf(other) !== key));
  });
  if (!waiting) return action;

  const from = placedKeyOf(waiting);
  const rewrite = (text: string) =>
    text.replace(INSERTED, (placeholder, key: string) => (key === from ? placeholderOf(waiting.key) : placeholder));
  // One key that moved may free the key another input waits for.
  return withPlacedKeys(
    {
      ...action,
      arguments: action.arguments.map((input) => (input === waiting ? { ...input, placedKey: input.key } : input)),
      request: rewritten(action.request, rewrite),
    },
    rewritten,
  );
}

/** The action with one argument changed. A new key is also written where the request uses the old one. */
export function withArgument<Request>(
  action: DraftAction<Request>,
  argument: DraftArgument,
  rewritten: RequestRewriter<Request>,
): DraftAction<Request> {
  const changed = action.arguments.map((item) =>
    item.uid !== argument.uid
      ? item
      : // Remember what the request has before the key moves away from it.
        { ...argument, ...(argument.key === item.key ? {} : { placedKey: placedKeyOf(item) }) },
  );
  return withPlacedKeys({ ...action, arguments: changed }, rewritten);
}

/** The action without one argument, which may free the key a sibling waits for. */
export function withoutArgument<Request>(
  action: DraftAction<Request>,
  uid: string,
  rewritten: RequestRewriter<Request>,
): DraftAction<Request> {
  return withPlacedKeys({ ...action, arguments: action.arguments.filter((item) => item.uid !== uid) }, rewritten);
}
