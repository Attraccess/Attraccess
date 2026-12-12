import {
  READER_UI_LIMITS,
  READER_UI_SCREEN_LIMITS,
  type ReaderUiButtonNode,
  type ReaderUiWireNode,
} from '@attraccess/plugins-backend-sdk';
import { ID_RE, Reject, checkEnum, checkText, run, utf8Bytes, type ReaderUiValidation } from './reader-ui.checks';
import { validateTree } from './reader-ui.nodes';

/** Room for the fields the host adds (ids, owner, times) in the payload limit. */
const ENVELOPE_BYTES = 320;

export interface ValidatedScreen {
  key: string;
  back: 'action' | 'close';
  state: unknown;
  /** What goes to the reader. */
  content: { title: string; body: ReaderUiWireNode; actions?: ReaderUiButtonNode[] };
}

/** Validates and sanitizes a plugin screen in wire form (see `toWireTree`). */
export function validatePluginScreen(raw: Record<string, unknown>): ReaderUiValidation<ValidatedScreen> {
  return run(() => {
    const { key, state } = raw;
    if (typeof key !== 'string' || !ID_RE.test(key)) throw new Reject('bad-id');
    const rawActions = raw['actions'] ?? [];
    if (!Array.isArray(rawActions)) throw new Reject('invalid-shape');
    if (rawActions.length > READER_UI_SCREEN_LIMITS.maxActions) throw new Reject('too-many-nodes');
    const { tree, nodes } = validateTree(raw['body'], 'screen');
    const actions = rawActions.map((action) => validateTree(action, 'screen').tree);
    if (actions.some((action) => action.t !== 'button')) throw new Reject('unknown-component');
    if (nodes + actions.length > READER_UI_SCREEN_LIMITS.maxNodes) throw new Reject('too-many-nodes');
    const content = {
      // A result screen may go without a title.
      title: raw['title'] === '' ? '' : checkText(raw['title'], READER_UI_SCREEN_LIMITS.maxTitleChars, 'text-too-long'),
      body: tree,
      ...(actions.length > 0 ? { actions: actions as ReaderUiButtonNode[] } : {}),
    };
    if (utf8Bytes(content) > READER_UI_LIMITS.maxPayloadBytes - ENVELOPE_BYTES) throw new Reject('payload-too-large');
    if (utf8Bytes(state ?? null) > READER_UI_SCREEN_LIMITS.maxStateBytes) throw new Reject('payload-too-large');
    return { key, back: checkEnum(raw['back'], ['action', 'close'] as const) ?? 'close', state, content };
  });
}
