import type { PluginChoice, PluginConfirmation, ReaderUiCapabilities } from '@attraccess/plugins-backend-sdk';
import type { UiTapTarget } from './ui-tap-targets';

/** One card authentication on a reader. Steps and user-scoped slots are bound to it. */
export interface CardSessionState {
  id: string;
  userId: number;
  language: 'en' | 'de';
  issuedAt: number;
  expiryTimer: NodeJS.Timeout | null;
}

export type UiStepKind = 'start' | 'post-stop' | 'card-confirm';

export interface UiStepState {
  stepId: string;
  kind: UiStepKind;
  plugin: string;
  stepKey: string;
  requestId: number;
  readerId: number;
  cardSessionId: string;
  userId: number;
  resourceId: number;
  action: 'start' | 'takeover';
  projectId?: number;
  issuedAt: number;
  /** Epoch ms after which the answer is rejected (TTL plus grace). */
  deadline: number;
  /** Plugin step keys confirmed earlier in the same start attempt. */
  satisfied: Record<string, string[]>;
  confirmation?: PluginConfirmation;
  choice?: PluginChoice;
  timer: NodeJS.Timeout | null;
}

export interface UiContributionRecord {
  plugin: string;
  resourceId: number;
  slot: string;
  key: string;
  revision: number;
  hash: string;
  nodes: number;
  status: 'rendered' | 'degraded' | 'skipped';
  reason?: string;
  expiresAtMs?: number;
  /** The last message for this contribution carried a tree, so the reader may still show it. */
  sent: boolean;
  /** Built while a card session was live, so it may show user-specific content. */
  userScoped: boolean;
  /** The card session a user-scoped record was sent under. */
  cardSessionId?: string;
  /** What can be tapped in it (`resource.details.actions` only). */
  targets?: UiTapTarget[];
}

/** Minimal limiter surface, so this file does not depend on the limiter implementation. */
export interface UiSlotLimiter {
  take(key: string, now: number): number;
}

export interface UiSlotsState {
  capabilities: ReaderUiCapabilities | null;
  /** Latest message id per contribution key, so a newer revision supersedes a pending retry. */
  inflight: Map<string, number>;
  /** Last revision per contribution key for the whole connection: a re-add continues, never restarts at 1. */
  revisions: Map<string, number>;
  contributions: Map<string, UiContributionRecord>;
  /** Resource ids of the reader, null until loaded. Refreshed when the reader is updated. */
  resourceIds: number[] | null;
  /** `plugin|resourceId` of provider calls that have not settled yet (even after their timeout). */
  pendingProviders: Set<string>;
  /** Those of them whose answer a sync went on without. When the last one settles, the slots sync once more. */
  missedProviders: Set<string>;
  /** A late answer may start one sync; only a sync with another cause allows the next. Stops slow providers looping. */
  lateSyncAllowed: boolean;
  /** Rate limit windows of this connection only. */
  limiter: UiSlotLimiter;
  timers: Map<string, NodeJS.Timeout>;
  flushTimer: NodeJS.Timeout | null;
  /** Coalesces plugin invalidations into one sync. */
  invalidateTimer: NodeJS.Timeout | null;
  syncing: boolean;
  /** Set while a sync is running and another was requested. */
  resync: boolean;
  /** The next sync replaces or removes user-scoped content without waiting for the rate limit (sign-in/out). */
  privacyFlush: boolean;
}

/** A plugin screen the reader shows. */
export interface UiOpenScreen {
  screenId: string;
  revision: number;
  /** The revision that answered the last tap. A tap may be made on any later one: those only refreshed the page. */
  since: number;
  plugin: string;
  resourceId: number;
  cardSessionId: string;
  key: string;
  back: 'action' | 'close';
  /** The plugin's state as JSON; it never goes to the reader. */
  state: string;
  targets: UiTapTarget[];
  /** What the reader shows, as JSON, to tell whether a refreshed page differs. */
  content: string;
}

export interface UiScreenState {
  open: UiOpenScreen | null;
  /** The tap being handled, at most one. Replaced or cleared when its answer is not wanted any more. */
  turn: { session: CardSessionState } | null;
  /** Number of the last accepted tap; the reader counts up per connection. */
  lastSeq: number;
  /** Flood protection. */
  window: { since: number; taps: number };
  /** The last screen message, so a pending retry of an earlier one is dropped. */
  latest: Record<string, unknown> | null;
  /** The next look at the open screen, see `UiScreenService.scheduleRefresh`. */
  refreshTimer: NodeJS.Timeout | null;
}

export function contributionKey(resourceId: number, slot: string, plugin: string, key: string): string {
  return `${resourceId}|${slot}|${plugin}|${key}`;
}
