import {
  READER_UI_BUTTON_ICONS,
  READER_UI_BUTTON_VARIANTS,
  READER_UI_ICONS,
  READER_UI_LIMITS,
  READER_UI_SCREEN_LIMITS,
  READER_UI_SCREEN_TEXT_STYLES,
  READER_UI_TEXT_STYLES,
  READER_UI_TONES,
  type ReaderUiTone,
  type ReaderUiWireNode,
} from '@attraccess/plugins-backend-sdk';
import { ID_RE, Reject, checkEnum, checkInt, checkText, compact } from './reader-ui.checks';
import { canvasNode } from './reader-ui.canvas';
import { calendarNode, timelineNode } from './reader-ui.screen-components';

/** Where a tree is shown: buttons need the actions slot or a screen, and some looks exist on screens only. */
export type ReaderUiSurface = 'slot' | 'actions-slot' | 'screen';

interface WalkState {
  nodes: number;
  surface: ReaderUiSurface;
  /** A screen has room for one calendar and one timeline. */
  large: Set<string>;
}

type NodeRecord = Record<string, unknown>;
type NodeBuilder = (n: NodeRecord, tone: ReaderUiTone | undefined, depth: number, state: WalkState) => ReaderUiWireNode;

const optionalBool = (value: unknown): boolean | undefined => (typeof value === 'boolean' ? value : undefined);
const onScreen = (state: WalkState) => state.surface === 'screen';

const buildContainer =
  (t: 'col' | 'row'): NodeBuilder =>
  (n, tone, depth, state) => {
    const rawChildren = n['c'];
    if (rawChildren !== undefined && !Array.isArray(rawChildren)) throw new Reject('invalid-shape');
    const c = (rawChildren as unknown[] | undefined)?.map((child) => walk(child, depth + 1, state));
    return compact({
      t,
      c,
      gap: checkInt(n['gap'], 0, 32),
      pad: checkInt(n['pad'], 0, 32),
      fill: optionalBool(n['fill']),
      tone,
    }) as ReaderUiWireNode;
  };

const buildText: NodeBuilder = (n, tone, _depth, state) => {
  const screen = onScreen(state);
  const max = screen ? READER_UI_SCREEN_LIMITS.maxTextChars : READER_UI_LIMITS.maxTextChars;
  return compact({
    t: 'text',
    text: checkText(n['text'], max, 'text-too-long'),
    style: checkEnum(n['style'], screen ? READER_UI_SCREEN_TEXT_STYLES : READER_UI_TEXT_STYLES),
    fill: optionalBool(n['fill']),
    ...(screen ? { align: checkEnum(n['align'], ['left', 'center'] as const), tone } : {}),
  }) as ReaderUiWireNode;
};

const buildBadge: NodeBuilder = (n, tone, _depth, state) => {
  const max = onScreen(state) ? READER_UI_SCREEN_LIMITS.maxButtonChars : READER_UI_LIMITS.maxListRowChars;
  return compact({ t: 'badge', text: checkText(n['text'], max, 'text-too-long'), tone }) as ReaderUiWireNode;
};

const buildIcon: NodeBuilder = (n, tone, _depth, state) => {
  const name = checkEnum(n['name'], READER_UI_ICONS, false);
  if (name === 'lock' && tone === 'danger') throw new Reject('danger-lock');
  const large = onScreen(state) ? optionalBool(n['large']) : undefined;
  return compact({ t: 'icon', name, tone, large }) as ReaderUiWireNode;
};

const buildButton: NodeBuilder = (n, _tone, _depth, state) => {
  if (state.surface === 'slot') throw new Reject('button-in-slot');
  const id = n['id'];
  // Ids of the host start with an underscore.
  if (typeof id !== 'string' || !ID_RE.test(id) || id.startsWith('_')) throw new Reject('bad-id');
  const icon = checkEnum(n['icon'], READER_UI_BUTTON_ICONS);
  const label = (value: unknown) => checkText(value, READER_UI_SCREEN_LIMITS.maxButtonChars, 'text-too-long');
  const max = READER_UI_SCREEN_LIMITS.maxValue;
  return compact({
    t: 'button',
    id,
    text: icon && n['text'] === '' ? '' : label(n['text']),
    variant: checkEnum(n['variant'], READER_UI_BUTTON_VARIANTS),
    value: checkInt(n['value'], -max, max),
    caption: n['caption'] === undefined ? undefined : label(n['caption']),
    icon,
    chevron: optionalBool(n['chevron']),
    selected: optionalBool(n['selected']),
    current: optionalBool(n['current']),
    disabled: optionalBool(n['disabled']),
    w: checkInt(n['w'], 1, READER_UI_SCREEN_LIMITS.maxButtonWidth),
    grow: checkInt(n['grow'], 1, 100),
  }) as ReaderUiWireNode;
};

const buildProgress: NodeBuilder = (n, tone) => {
  const value = n['value'];
  if (typeof value !== 'number' || !Number.isFinite(value) || value < 0 || value > 100) {
    throw new Reject('invalid-shape');
  }
  return compact({ t: 'progress', value, tone }) as ReaderUiWireNode;
};

const buildCountdown: NodeBuilder = (n, tone) => {
  const toMs = n['toMs'];
  if (typeof toMs !== 'number' || !Number.isSafeInteger(toMs) || toMs < 0) throw new Reject('invalid-shape');
  return compact({ t: 'countdown', toMs, tone }) as ReaderUiWireNode;
};

const buildSpacer: NodeBuilder = (n, _tone, _depth, state) =>
  compact({
    t: 'spacer',
    h: checkInt(n['h'], 0, 64),
    fill: onScreen(state) ? optionalBool(n['fill']) : undefined,
  }) as ReaderUiWireNode;

const screenOnly =
  (build: (n: NodeRecord) => ReaderUiWireNode): NodeBuilder =>
  (n, _tone, _depth, state) => {
    if (!onScreen(state)) throw new Reject('unknown-component');
    if (state.large.has(String(n['t']))) throw new Reject('too-many-nodes');
    state.large.add(String(n['t']));
    return build(n);
  };

const NODE_BUILDERS: Record<string, NodeBuilder> = {
  col: buildContainer('col'),
  row: buildContainer('row'),
  text: buildText,
  badge: buildBadge,
  icon: buildIcon,
  button: buildButton,
  progress: buildProgress,
  countdown: buildCountdown,
  spacer: buildSpacer,
  calendar: screenOnly(calendarNode),
  timeline: screenOnly(timelineNode),
  // The whole body, never a part of one.
  canvas: (n, tone, depth, state) => {
    if (onScreen(state) && depth > 1) throw new Reject('invalid-shape');
    return screenOnly(canvasNode)(n, tone, depth, state);
  },
};

function walk(raw: unknown, depth: number, state: WalkState): ReaderUiWireNode {
  if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) throw new Reject('invalid-shape');
  if (depth > READER_UI_LIMITS.maxDepth) throw new Reject('too-deep');
  state.nodes += 1;
  if (state.nodes > READER_UI_LIMITS.maxNodes) throw new Reject('too-many-nodes');

  const n = raw as NodeRecord;
  const t = n['t'];
  const build = typeof t === 'string' && Object.hasOwn(NODE_BUILDERS, t) ? NODE_BUILDERS[t] : undefined;
  if (!build) throw new Reject('unknown-component');
  return build(n, checkEnum(n['tone'], READER_UI_TONES), depth, state);
}

/** Checks and sanitizes a wire tree for one surface. Throws {@link Reject}. */
export function validateTree(tree: unknown, surface: ReaderUiSurface): { tree: ReaderUiWireNode; nodes: number } {
  const state: WalkState = { nodes: 0, surface, large: new Set() };
  const result = walk(tree, 1, state);
  return { tree: result, nodes: state.nodes };
}
