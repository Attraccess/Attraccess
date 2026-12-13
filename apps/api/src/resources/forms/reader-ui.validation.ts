import { z } from 'zod';
import {
  NO_SCREEN_POLICIES,
  READER_UI_DETAILS_TEXTS_VERSION,
  READER_UI_LIMITS,
  READER_UI_SCHEMA_VERSION,
  READER_UI_SCREEN_VERSION,
  READER_UI_SLOTS,
  READER_UI_SLOT_IDS,
  READER_UI_SLOT_NODE_BUDGET,
  READER_UI_STEP_KINDS,
  READER_UI_TIMING,
  READER_UI_TONES,
  type PluginChoice,
  type PluginConfirmation,
  type ReaderUiCapabilities,
  type ReaderUiSlotId,
} from '@attraccess/plugins-backend-sdk';
import {
  ID_RE,
  Reject,
  checkEnum,
  checkText,
  compact,
  isCoreStatusString,
  run,
  sanitizeUiText,
  utf8Bytes,
  type ReaderUiValidation,
} from './reader-ui.checks';
import { validateTree } from './reader-ui.nodes';

export { isCoreStatusString, sanitizeUiText, utf8Bytes } from './reader-ui.checks';
export type { ReaderUiRejectReason, ReaderUiValidation } from './reader-ui.checks';

export interface ValidatedSlotUpdate {
  payload: Record<string, unknown>;
  nodes: number;
}

const slotEnvelope = z.object({
  resourceId: z.number().int().nonnegative(),
  slot: z.string(),
  revision: z.number().int().nonnegative(),
  owner: z.string().min(1).max(64),
  key: z.string().regex(ID_RE),
  serverNowMs: z.number().int().nonnegative(),
  expiresAtMs: z.number().int().nonnegative().optional(),
  tree: z.unknown(),
});

/** Validates and sanitizes a `UI_SLOT_UPDATE` payload; `tree: null` (removal) is always accepted. */
export function validateSlotUpdate(raw: unknown): ReaderUiValidation<ValidatedSlotUpdate> {
  return run(() => {
    if (utf8Bytes(raw) > READER_UI_LIMITS.maxPayloadBytes) throw new Reject('payload-too-large');
    const parsed = slotEnvelope.safeParse(raw);
    if (!parsed.success) throw new Reject('invalid-shape');
    const env = parsed.data;
    if (!(READER_UI_SLOT_IDS as readonly string[]).includes(env.slot)) throw new Reject('unknown-slot');
    if (env.tree === null) return { payload: { ...env }, nodes: 0 };

    const { tree, nodes } = validateTree(
      env.tree,
      env.slot === READER_UI_SLOTS.RESOURCE_DETAILS_ACTIONS ? 'actions-slot' : 'slot',
    );
    const budget = READER_UI_SLOT_NODE_BUDGET[env.slot as ReaderUiSlotId];
    if (nodes > budget) throw new Reject('slot-budget');
    if (env.slot === READER_UI_SLOTS.RESOURCE_DETAILS_CARD && tree.t !== 'text') throw new Reject('invalid-shape');
    if (env.slot === READER_UI_SLOTS.RESOURCE_LIST_ROW_STATUS || env.slot === READER_UI_SLOTS.RESOURCE_DETAILS_STATUS) {
      if (tree.t !== 'text' && tree.t !== 'badge') throw new Reject('invalid-shape');
      if (Array.from(tree.text).length > READER_UI_LIMITS.maxListRowChars) throw new Reject('text-too-long');
    }
    const payload = { ...env, tree };
    if (utf8Bytes(payload) > READER_UI_LIMITS.maxPayloadBytes) throw new Reject('payload-too-large');
    return { payload, nodes };
  });
}

const stepAction = z.object({
  id: z.string().regex(ID_RE),
  role: z.enum(['cancel', 'confirm', 'ok']),
  label: z.string().optional(),
});

const stepEnvelope = z.object({
  requestId: z.number().int().nonnegative(),
  stepId: z.string().regex(/^[A-Za-z0-9_-]{22}$/),
  kind: z.enum([...READER_UI_STEP_KINDS, 'card-confirm']),
  resourceId: z.number().int().nonnegative(),
  serverNowMs: z.number().int().nonnegative(),
  expiresAtMs: z.number().int().nonnegative(),
  title: z.string(),
  body: z.string(),
  tone: z.enum(READER_UI_TONES as [string, ...string[]]).optional(),
  countdownToMs: z.number().int().nonnegative().optional(),
  actions: z.array(stepAction).max(2).optional(),
  choices: z.array(z.object({ id: z.string(), label: z.string() })).optional(),
});

// Shared by the wire step check and the plugin result checks, so the two can never disagree.
const stepTitle = (value: unknown) => checkText(value, READER_UI_LIMITS.maxTextChars, 'text-too-long');
const stepBody = (value: unknown) => checkText(value, READER_UI_LIMITS.maxTextChars * 2, 'text-too-long');
const optionalLabel = (value: unknown) => {
  if (value === undefined) return undefined;
  if (typeof value !== 'string') throw new Reject('invalid-shape');
  return checkLabel(value);
};

function stepChoices(raw: unknown): { id: string; label: string }[] {
  if (!Array.isArray(raw)) throw new Reject('invalid-shape');
  if (raw.length === 0 || raw.length > READER_UI_LIMITS.maxChoices) throw new Reject('too-many-choices');
  return raw.map((choice: { id?: unknown; label?: unknown } | null) => {
    if (typeof choice?.id !== 'string' || !ID_RE.test(choice.id)) throw new Reject('bad-id');
    if (typeof choice.label !== 'string') throw new Reject('invalid-shape');
    return { id: choice.id, label: checkLabel(choice.label) };
  });
}

/** Validates and sanitizes a `UI_STEP_REQUEST` payload. */
export function validateStepRequest(raw: unknown): ReaderUiValidation<Record<string, unknown>> {
  return run(() => {
    const parsed = stepEnvelope.safeParse(raw);
    if (!parsed.success) throw new Reject('invalid-shape');
    const step = parsed.data;
    const out: Record<string, unknown> = { ...step, title: stepTitle(step.title), body: stepBody(step.body) };
    if (step.actions) out['actions'] = step.actions.map((a) => compact({ ...a, label: optionalLabel(a.label) }));
    if (step.kind === 'choose') out['choices'] = stepChoices(step.choices ?? []);
    else if (step.choices) throw new Reject('invalid-shape');
    if (utf8Bytes(out) > READER_UI_LIMITS.maxPayloadBytes) throw new Reject('payload-too-large');
    return out;
  });
}

function stepKey(value: unknown): string {
  if (typeof value !== 'string' || !ID_RE.test(value)) throw new Reject('bad-id');
  return value;
}

/** Finite seconds clamped to [min, max]; a missing value takes the default. */
function ttlSec(value: unknown, min: number, max: number, fallback: number): number {
  if (value === undefined) return fallback;
  if (typeof value !== 'number' || !Number.isFinite(value)) throw new Reject('invalid-shape');
  return Math.min(Math.max(value, min), max);
}

function countdownDate(value: unknown): Date | undefined {
  if (value === undefined) return undefined;
  if (!(value instanceof Date) || !Number.isFinite(value.getTime()) || value.getTime() < 0) {
    throw new Reject('invalid-shape');
  }
  return value;
}

/** Validates and sanitizes a plugin's pre-start confirmation; `expiresInSec` comes back clamped to [10, 120]. */
export function validatePluginConfirmation(raw: unknown): ReaderUiValidation<PluginConfirmation> {
  return run(() => {
    if (typeof raw !== 'object' || raw === null) throw new Reject('invalid-shape');
    const c = raw as Record<string, unknown>;
    return compact({
      stepKey: stepKey(c['stepKey']),
      title: stepTitle(c['title']),
      body: stepBody(c['body']),
      tone: checkEnum(c['tone'], READER_UI_TONES),
      confirmLabel: optionalLabel(c['confirmLabel']),
      cancelLabel: optionalLabel(c['cancelLabel']),
      countdownTo: countdownDate(c['countdownTo']),
      expiresInSec: ttlSec(c['expiresInSec'], 10, READER_UI_TIMING.stepMaxTtlSec, READER_UI_TIMING.stepDefaultTtlSec),
      noScreenPolicy: checkEnum(c['noScreenPolicy'], NO_SCREEN_POLICIES),
    }) as PluginConfirmation;
  });
}

/** Validates and sanitizes a plugin's post-stop question; `expiresInSec` comes back clamped to [5, 30]. */
export function validatePluginChoice(raw: unknown): ReaderUiValidation<PluginChoice> {
  return run(() => {
    if (typeof raw !== 'object' || raw === null) throw new Reject('invalid-shape');
    const c = raw as Record<string, unknown>;
    if (typeof c['onAnswer'] !== 'function') throw new Reject('invalid-shape');
    const choices = stepChoices(c['choices']);
    if (!choices.some((choice) => choice.id === c['defaultOnTimeout'])) throw new Reject('bad-id');
    return {
      stepKey: stepKey(c['stepKey']),
      title: stepTitle(c['title']),
      body: stepBody(c['body']),
      choices,
      defaultOnTimeout: c['defaultOnTimeout'] as string,
      expiresInSec: ttlSec(
        c['expiresInSec'],
        5,
        READER_UI_TIMING.postStopMaxTtlSec,
        READER_UI_TIMING.postStopDefaultTtlSec,
      ),
      onAnswer: c['onAnswer'] as PluginChoice['onAnswer'],
    };
  });
}

function checkLabel(label: string): string {
  const clean = sanitizeUiText(label);
  if (Buffer.byteLength(clean, 'latin1') > READER_UI_LIMITS.maxLabelBytes || clean.length === 0) {
    throw new Reject('label-too-long');
  }
  if (isCoreStatusString(clean)) throw new Reject('core-string-spoof');
  return clean;
}

const capabilitiesSchema = z.object({
  schemaVersion: z.number().int().min(1).max(1000),
  components: z.array(z.string().max(16)).max(16),
  slots: z.array(z.string().max(40)).max(8),
  steps: z.array(z.string().max(16)).max(4),
  maxPayloadBytes: z.number().int().min(0).max(65535),
  maxNodes: z.number().int().min(0).max(255),
  maxDepth: z.number().int().min(0).max(16),
  maxLiveNodes: z.number().int().min(0).max(1024),
  display: z
    .object({ w: z.number().int().min(1).max(4096), h: z.number().int().min(1).max(4096), touch: z.boolean() })
    .nullable(),
  input: z.object({ touch: z.boolean(), buttons: z.number().int().min(0).max(16), cardHold: z.boolean() }),
  feedback: z.object({ leds: z.boolean(), beeper: z.boolean() }),
  charset: z.literal('latin1'),
  images: z.boolean(),
  screens: z.object({ version: z.number().int().min(1).max(1000) }).optional(),
  details: z.object({ version: z.number().int().min(1).max(1000) }).optional(),
});

/** Validates `capabilities.ui` from READER_FIRMWARE_INFO. Missing or invalid input means schemaVersion 0 (null). */
export function validateReaderUiCapabilities(raw: unknown): ReaderUiCapabilities | null {
  if (raw === undefined || raw === null) return null;
  const parsed = capabilitiesSchema.safeParse(raw);
  if (!parsed.success) return null;
  const caps = parsed.data;
  // Never trust the reader to raise our limits; clamp to the host schema.
  return {
    ...caps,
    display: caps.display ?? null,
    maxPayloadBytes: Math.min(caps.maxPayloadBytes, READER_UI_LIMITS.maxPayloadBytes),
    maxNodes: Math.min(caps.maxNodes, READER_UI_LIMITS.maxNodes),
    maxDepth: Math.min(caps.maxDepth, READER_UI_LIMITS.maxDepth),
    maxLiveNodes: Math.min(caps.maxLiveNodes, READER_UI_LIMITS.maxLiveNodes),
    schemaVersion: Math.min(caps.schemaVersion, READER_UI_SCHEMA_VERSION),
    ...(caps.screens ? { screens: { version: Math.min(caps.screens.version, READER_UI_SCREEN_VERSION) } } : {}),
    ...(caps.details ? { details: { version: Math.min(caps.details.version, READER_UI_DETAILS_TEXTS_VERSION) } } : {}),
  };
}

/** Sanitizes and checks one plugin-supplied string (step title/body, block reason, label). */
export function cleanPluginText(text: unknown, max: number): ReaderUiValidation<string> {
  return run(() => checkText(text, max, 'text-too-long'));
}

/** Sanitizes and checks a button label (<= 31 bytes after transliteration). */
export function cleanPluginLabel(label: unknown): ReaderUiValidation<string> {
  return run(() => {
    if (typeof label !== 'string') throw new Reject('invalid-shape');
    return checkLabel(label);
  });
}
