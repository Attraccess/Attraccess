// Shapes and rules of command execution, shared by the backend command service, the REST API, the plugin frontend and
// the actions offered to flows. Plain data and pure functions.
import type { CommandDefinition, ProfileKey } from './types';

/** `direct`: a person or API token. `flow`: a flow node, which has no confirmation step. */
/** `restore`: Attraccess puts the device back into the state a flow set last. */
export type CommandOrigin = 'direct' | 'flow' | 'restore';

/** `requested`: sent or being sent. `accepted`: the device took it (protocol acceptance). `settled`: it has a result. */
export type CommandPhase = 'requested' | 'accepted' | 'settled';

/** The final outcome of a dispatched command. It never changes once set. */
export const COMMAND_RESULTS = [
  'confirmed',
  'rejected',
  'not_sent',
  'contradicted',
  'unconfirmed',
  'uncertain',
  'sidecar_lost_after_acceptance',
] as const;
export type CommandResultCode = (typeof COMMAND_RESULTS)[number];

/** Why a result is `uncertain`. */
export const COMMAND_REASONS = ['timeout', 'sidecar_lost_before_acceptance', 'interrupted'] as const;
export type CommandReason = (typeof COMMAND_REASONS)[number];

/** Results that leave open whether the device acted. A later report is recorded, the result stays. */
export const UNCERTAIN_RESULTS: readonly CommandResultCode[] = [
  'uncertain',
  'unconfirmed',
  'sidecar_lost_after_acceptance',
];

/** Why a command was refused before anything was sent, in the order the rules are checked. */
export const COMMAND_REFUSALS = [
  'permission_denied',
  'command_id_conflict',
  'unknown_device',
  'unknown_endpoint',
  'unknown_command',
  'invalid_arguments',
  'unsupported_feature',
  'device_unreachable',
  'device_faulted',
  'device_stale',
  'sidecar_unavailable',
  'sidecar_incompatible',
  'confirmation_required',
  'pin_required',
  'command_in_flight',
  'state_unknown',
] as const;
export type CommandRefusalReason = (typeof COMMAND_REFUSALS)[number];

export type CommandArgs = Record<string, number | boolean>;

export interface LateReport {
  /** When the device observed the value. */
  at: string;
  value: unknown;
  matchesRequested: boolean;
}

/** One dispatched command with its phases recorded separately. */
export interface CommandOutcomeView {
  commandId: string;
  correlationId: string | null;
  nodeId: string;
  endpointId: number;
  profileKey: ProfileKey | null;
  command: string | null;
  args: CommandArgs;
  origin: CommandOrigin;
  confirmationGiven: boolean;
  requestedValue: unknown;
  requestedAt: string;
  requestedBy: number | null;
  phase: CommandPhase;
  /** Null while pending. */
  result: CommandResultCode | null;
  reason: CommandReason | null;
  acceptedAt: string | null;
  rejectedAt: string | null;
  /** The device's status of a rejection, such as `BUSY`. */
  rejectedStatus: string | null;
  /** When the Reported State confirmed (or contradicted) the command. */
  reportedAt: string | null;
  reportedValue: unknown;
  timedOutAt: string | null;
  lateReport: LateReport | null;
  /** The command may or may not have taken effect. */
  uncertainActuation: boolean;
}

/** Whether a direct command must be confirmed. Switching a dimmer to level 0 turns it off: no power-on. Unlocking and
 * unbolting a door always must. */
export function requiresConfirmation(command: Pick<CommandDefinition, 'confirmation'>, args: CommandArgs): boolean {
  if (!command.confirmation) return false;
  return !(command.confirmation === 'power-on' && args.level === 0);
}
