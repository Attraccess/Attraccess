// The command state machine on one remembered command. A command's `result` is set at most once; what arrives
// afterwards only fills in phases or records a late report.
import { COMMAND_NOT_SENT } from '@attraccess/matter-contract';
import { UNCERTAIN_RESULTS, type CommandReason, type CommandResultCode } from '../../shared/profiles';
import { canonicalJson } from './canonical';
import { matchesRequest, type CommandRecord } from './registry';

/** A command that got its result, or a late report: both go to the audit log. */
export type CommandNotice = { command: CommandRecord; kind: 'result' | 'late' };

type Settlement = {
  result: CommandResultCode;
  reason?: CommandReason;
  failureCode?: string;
  reportedAt?: string | null;
  /** Canonical JSON. */
  reportedValue?: string | null;
};

const STATE_OF: Record<CommandResultCode, CommandRecord['outcome']> = {
  confirmed: 'reported',
  rejected: 'failed',
  not_sent: 'failed',
  contradicted: 'failed',
  unconfirmed: 'uncertain',
  uncertain: 'uncertain',
  sidecar_lost_after_acceptance: 'uncertain',
};

/** Gives a pending command its final result. False when it already has one. */
export function settleCommand(
  command: CommandRecord,
  settlement: Settlement,
  now: string,
  notices: CommandNotice[],
): boolean {
  if (command.result !== null) return false;
  const { result, reason, failureCode } = settlement;
  command.result = result;
  command.reason = reason ?? null;
  command.outcome = STATE_OF[result];
  command.reportedAt = settlement.reportedAt ?? command.reportedAt;
  command.reportedValue = settlement.reportedValue ?? command.reportedValue;
  command.failureCode = failureCode ?? command.failureCode;
  if (result === 'rejected') command.rejectedAt = now;
  if (reason === 'timeout') command.timedOutAt = now;
  command.uncertainActuation = UNCERTAIN_RESULTS.includes(result);
  notices.push({ command, kind: 'result' });
  return true;
}

/** Ends a command nobody follows any more (the plugin stops): `uncertain` before an answer, `unconfirmed` after one. */
export function endInterrupted(command: CommandRecord, now: string, notices: CommandNotice[]): boolean {
  const settlement: Settlement =
    command.acceptedAt === null ? { result: 'uncertain', reason: 'interrupted' } : { result: 'unconfirmed' };
  return settleCommand(command, settlement, now, notices);
}

/**
 * The device accepted the command. When a confirming value was already reported since the request, that report is the
 * confirmation. A command nothing on the device can confirm (no state key) ends `unconfirmed` here. A command with a
 * result only gets the phase filled in.
 */
export function acceptCommand(command: CommandRecord, acceptedAt: string, now: string, notices: CommandNotice[]): void {
  command.acceptedAt ??= acceptedAt;
  if (command.result !== null) return;
  command.outcome = 'accepted';
  if (command.stateKeys.length === 0) {
    settleCommand(command, { result: 'unconfirmed' }, now, notices);
    return;
  }
  if (command.earlyReport) {
    const confirmed = { reportedAt: command.earlyReport.at, reportedValue: command.earlyReport.value };
    settleCommand(command, { result: 'confirmed', ...confirmed }, now, notices);
  }
}

/** What the sidecar said about an invoke, from its answer or a `command.outcome` event. */
export function applySidecarOutcome(
  command: CommandRecord,
  outcome: { outcome: string; acceptedAt?: string | null; failureCode?: string | null },
  now: string,
  notices: CommandNotice[],
): void {
  const failureCode = outcome.failureCode ?? undefined;
  if (outcome.outcome === 'accepted' || outcome.outcome === 'reported') {
    return acceptCommand(command, outcome.acceptedAt ?? now, now, notices);
  }
  if (outcome.outcome === 'failed') {
    const result = failureCode === COMMAND_NOT_SENT ? 'not_sent' : 'rejected';
    const settled = settleCommand(command, { result, failureCode }, now, notices);
    // A rejection that arrives after the command ended uncertain is a phase of its own; the result stays.
    if (!settled && result === 'rejected' && command.rejectedAt === null) {
      command.rejectedAt = now;
      command.failureCode = failureCode ?? null;
    }
    return;
  }
  if (outcome.outcome === 'uncertain') {
    settleCommand(command, { result: 'uncertain', reason: 'timeout' }, now, notices);
  }
}

/**
 * A value the device reported live (not a subscription's first report). It confirms the command; after an uncertain
 * result it is recorded as a late report.
 */
export function observeReport(
  command: CommandRecord,
  report: { value?: unknown; observedAt: string },
  receivedAt: string,
  notices: CommandNotice[],
): void {
  // Compared on the plugin's own clock on both sides, so a device clock running behind cannot hide a confirmation.
  if (Date.parse(receivedAt) < Date.parse(command.requestedAt)) return;
  const value = canonicalJson(report.value);
  const matches = matchesRequest(command, value);
  if (command.result === null) {
    // Not accepted yet: remembered, so the acceptance can resolve it. A later different value withdraws it.
    if (command.acceptedAt === null) command.earlyReport = matches ? { at: report.observedAt, value } : null;
    else if (matches) {
      const confirmed = { reportedAt: report.observedAt, reportedValue: value };
      settleCommand(command, { result: 'confirmed', ...confirmed }, receivedAt, notices);
    }
    return;
  }
  if (!UNCERTAIN_RESULTS.includes(command.result)) return;
  // The first late value is kept; only a matching one replaces a different one.
  if (command.lateReport && (!matches || matchesRequest(command, command.lateReport.value))) return;
  command.lateReport = { at: report.observedAt, value };
  notices.push({ command, kind: 'late' });
}
