import type { DraftAction, DraftArgument, DraftHeader } from './draft';

const INSERTED = /\{\{\s*args\.([a-zA-Z][a-zA-Z0-9_-]*)\s*\}\}/g;

/** What is written into an action where the value of the argument belongs. */
export const placeholderOf = (key: string): string => `{{args.${key}}}`;

/** The action with one argument changed. A new key is also written where the request uses the old one. */
export function withArgument(action: DraftAction, argument: DraftArgument): DraftAction {
  const before = action.arguments.find(({ uid }) => uid === argument.uid);
  const next = {
    ...action,
    arguments: action.arguments.map((item) => (item.uid === argument.uid ? argument : item)),
  };
  if (!before || before.key === argument.key) return next;

  const rewritten = (text: string) =>
    text.replace(INSERTED, (placeholder, key: string) =>
      key === before.key ? placeholderOf(argument.key) : placeholder,
    );
  const { request } = action;
  if (request.kind === 'mqtt') {
    const { topic, payload, reply } = request;
    return {
      ...next,
      request: {
        ...request,
        topic: rewritten(topic),
        payload: rewritten(payload),
        reply: reply && { ...reply, topic: rewritten(reply.topic) },
      },
    };
  }
  const header = (item: DraftHeader) =>
    item.secret || item.value === null ? item : { ...item, value: rewritten(item.value) };
  return {
    ...next,
    request: {
      ...request,
      method: rewritten(request.method),
      path: rewritten(request.path),
      body: rewritten(request.body),
      headers: request.headers.map(header),
    },
  };
}
