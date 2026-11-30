/** Whether a start or takeover attempt (or a door release) was let through. */
export enum ReleaseOutcome {
  GRANTED = 'granted',
  DENIED = 'denied',
}

/** Why an attempt was denied. Part of the public SCADA contract: values are never renamed. */
export const RELEASE_DENIAL_REASONS = [
  'no_introduction',
  'retraining_required',
  'maintenance',
  'out_of_order',
  'in_use',
  'not_permitted',
  'plugin_blocked',
  'unknown_card',
  'other',
] as const;

export type ReleaseDenialReason = (typeof RELEASE_DENIAL_REASONS)[number];

/** Where an attempt came from. */
export type ReleaseOrigin = 'web' | 'api' | 'reader' | 'plugin_reader' | 'supervision';

export interface ReleaseDecision {
  resourceId: number;
  outcome: ReleaseOutcome;
  /** Null for a granted attempt. */
  reason: ReleaseDenialReason | null;
  /** Null when nobody is known (an unknown card). */
  userId: number | null;
  origin: ReleaseOrigin;
  at: Date;
}

/** The persisted counter of one resource, outcome and reason. */
export interface ReleaseDecisionCounterRecord {
  resourceId: number;
  outcome: ReleaseOutcome;
  reason: ReleaseDenialReason | null;
  count: number;
  /** The newest decision counted here, and its user. */
  lastAt: Date;
  lastUserId: number | null;
}
