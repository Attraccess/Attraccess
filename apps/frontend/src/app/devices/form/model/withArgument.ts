import type { DraftAction, DraftArgument } from './draft';

const INSERTED = /\{\{\s*args\.([a-zA-Z][a-zA-Z0-9_-]*)\s*\}\}/g;

/** What is written into an action where the value of the argument belongs. */
export const placeholderOf = (key: string): string => `{{args.${key}}}`;

/** Rewrites each text of a request that may hold an input; each kind of device knows its own texts. */
export type RequestRewriter<Request> = (request: Request, rewrite: (text: string) => string) => Request;

/** The action with one argument changed. A new key is also written where the request uses the old one. */
export function withArgument<Request>(
  action: DraftAction<Request>,
  argument: DraftArgument,
  rewritten: RequestRewriter<Request>,
): DraftAction<Request> {
  const before = action.arguments.find(({ uid }) => uid === argument.uid);
  const next = {
    ...action,
    arguments: action.arguments.map((item) => (item.uid === argument.uid ? argument : item)),
  };
  if (!before || before.key === argument.key) return next;

  const rewrite = (text: string) =>
    text.replace(INSERTED, (placeholder, key: string) =>
      key === before.key ? placeholderOf(argument.key) : placeholder,
    );
  return { ...next, request: rewritten(action.request, rewrite) };
}
