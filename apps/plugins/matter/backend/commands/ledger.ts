// The command state machine on the stored rows (ATT-1011). Every function runs inside the caller's transaction. A
// command's `result` is set at most once; what arrives afterwards only fills in phases or records a late report.
import { COMMAND_NOT_SENT } from '@attraccess/matter-contract';
import { UNCERTAIN_RESULTS, type CommandReason, type CommandResultCode } from '../../shared/profiles';
import type { MatterCommand, MatterEndpointState } from '../devices/entities';
import { applyOutcome, canonicalJson, type Report } from '../devices/state-machine';
import type { MatterTables } from '../plugin-storage/access';

/** A command row that got its result, or a late report: both go to the audit log once committed. */
export type CommandNotice = { requestId: string; kind: 'result' | 'late' };

type Settlement = {
  result: CommandResultCode;
  reason?: CommandReason;
  failureCode?: string;
  acceptedAt?: string | null;
  reportedAt?: string | null;
  /** Canonical JSON, as the state rows keep values. */
  reportedValue?: string | null;
};

/** The state vocabulary a result maps to: what the endpoint's state row and the command's `outcome` say. */
const STATE_OF: Record<CommandResultCode, 'reported' | 'failed' | 'uncertain'> = {
  confirmed: 'reported',
  rejected: 'failed',
  not_sent: 'failed',
  contradicted: 'failed',
  unconfirmed: 'uncertain',
  uncertain: 'uncertain',
  sidecar_lost_after_acceptance: 'uncertain',
};

/** The commands that have no result and still wait for one. Rows written before version 6 never wait. */
export function pendingCommands(tables: MatterTables, endpointRef?: string): Promise<MatterCommand[]> {
  return tables.commands.find({
    where: { result: null, outcome: { in: ['requested', 'accepted'] }, ...(endpointRef ? { endpointRef } : {}) },
  });
}

/**
 * Ends a command nobody follows any more (a restart, a restored backup): `uncertain` before an answer, `unconfirmed`
 * after one. Never sent again.
 */
export function endInterrupted(
  tables: MatterTables,
  command: MatterCommand,
  now: string,
  notices: CommandNotice[],
): Promise<boolean> {
  const settlement: Settlement =
    command.acceptedAt === null ? { result: 'uncertain', reason: 'interrupted' } : { result: 'unconfirmed' };
  return settleCommand(tables, command, settlement, now, notices);
}

/**
 * Gives a pending command its final result. False when it already has one. The state rows that still carry this request
 * follow.
 */
export async function settleCommand(
  tables: MatterTables,
  command: MatterCommand,
  settlement: Settlement,
  now: string,
  notices: CommandNotice[],
): Promise<boolean> {
  const { result, reason, failureCode } = settlement;
  const state = STATE_OF[result];
  const acceptedAt = settlement.acceptedAt ?? command.acceptedAt;
  const changed = await tables.commands.update(
    { requestId: command.requestId, result: null },
    {
      result,
      reason: reason ?? null,
      outcome: state,
      acceptedAt,
      reportedAt: settlement.reportedAt ?? command.reportedAt,
      reportedValue: settlement.reportedValue ?? command.reportedValue,
      failureCode: failureCode ?? command.failureCode,
      rejectedAt: result === 'rejected' ? now : command.rejectedAt,
      timedOutAt: reason === 'timeout' ? now : command.timedOutAt,
      uncertainActuation: UNCERTAIN_RESULTS.includes(result),
    },
  );
  if (changed === 0) return false;
  for (const row of await stateRowsOf(tables, command)) {
    await tables.endpointState.upsert(
      { ...row, commandState: state, acceptedAt: acceptedAt ?? row.acceptedAt, updatedAt: now },
      { conflictOn: ['id'] },
    );
  }
  notices.push({ requestId: command.requestId, kind: 'result' });
  return true;
}

/** The state rows the command is still the current request of: its target key, and a key it implies. */
function stateRowsOf(tables: MatterTables, command: MatterCommand): Promise<MatterEndpointState[]> {
  return tables.endpointState.find({ where: { endpointRef: command.endpointRef, requestId: command.requestId } });
}

/**
 * The device accepted the command. When the requested value was already reported since the request, that report is the
 * confirmation. A command with a result only gets the phase filled in.
 */
export async function acceptCommand(
  tables: MatterTables,
  command: MatterCommand,
  acceptedAt: string,
  now: string,
  notices: CommandNotice[],
): Promise<void> {
  if (command.result !== null) {
    if (command.acceptedAt === null) {
      await tables.commands.update({ requestId: command.requestId }, { acceptedAt });
    }
    return;
  }
  await tables.commands.update(
    { requestId: command.requestId, result: null },
    { outcome: 'accepted', acceptedAt: command.acceptedAt ?? acceptedAt },
  );
  for (const row of await stateRowsOf(tables, command)) {
    const next = applyOutcome(row, command.requestId, { outcome: 'accepted', acceptedAt, reportedAt: null }, now);
    if (next === row) continue;
    await tables.endpointState.upsert(next, { conflictOn: ['id'] });
    if (next.commandState === 'reported' && next.stateKey === command.stateKey) {
      const confirmed = { reportedAt: next.commandReportedAt, reportedValue: next.reportedValue };
      await settleCommand(
        tables,
        { ...command, acceptedAt: command.acceptedAt ?? acceptedAt },
        { result: 'confirmed', ...confirmed },
        now,
        notices,
      );
    }
  }
}

/** What the sidecar said about an invoke, from its answer or a `command.outcome` event. */
export async function applySidecarOutcome(
  tables: MatterTables,
  command: MatterCommand,
  outcome: { outcome: string; acceptedAt?: string | null; failureCode?: string | null },
  now: string,
  notices: CommandNotice[],
): Promise<void> {
  const { failureCode } = outcome;
  if (outcome.outcome === 'accepted' || outcome.outcome === 'reported') {
    return acceptCommand(tables, command, outcome.acceptedAt ?? now, now, notices);
  }
  if (outcome.outcome === 'failed') {
    const result = failureCode === COMMAND_NOT_SENT ? 'not_sent' : 'rejected';
    const settled = await settleCommand(
      tables,
      command,
      { result, failureCode: failureCode ?? undefined },
      now,
      notices,
    );
    // A rejection that arrives after the command ended uncertain is a phase of its own; the result stays.
    if (!settled && result === 'rejected' && command.rejectedAt === null) {
      await tables.commands.update({ requestId: command.requestId }, { rejectedAt: now, failureCode });
    }
    return;
  }
  if (outcome.outcome === 'uncertain') {
    await settleCommand(tables, command, { result: 'uncertain', reason: 'timeout' }, now, notices);
  }
}

/**
 * A value report applied to a state row. It confirms the command the row resolved; after an uncertain result it is
 * recorded as a late report. A reconciliation or priming value does neither.
 */
export async function observeReport(
  tables: MatterTables,
  previous: MatterEndpointState,
  next: MatterEndpointState,
  report: Report,
  receivedAt: string,
  notices: CommandNotice[],
): Promise<void> {
  if (!next.requestId || report.reconciled || report.fault) return;
  const resolved = next.commandState === 'reported' && previous.commandState !== 'reported';
  // Only these two need the command row: a report that resolved it, or one after an uncertain end.
  if (!resolved && next.commandState !== 'uncertain') return;
  const command = await tables.commands.get(next.requestId);
  if (!command || command.stateKey !== next.stateKey) return;
  if (command.result === null) {
    if (resolved) {
      const confirmed = { reportedAt: next.commandReportedAt, reportedValue: next.reportedValue };
      await settleCommand(tables, command, { result: 'confirmed', ...confirmed }, receivedAt, notices);
    }
    return;
  }
  if (!UNCERTAIN_RESULTS.includes(command.result as CommandResultCode)) return;
  if (Date.parse(receivedAt) < Date.parse(command.requestedAt)) return;
  const value = canonicalJson(report.value);
  const matches = value === command.requestedValue;
  // The first late value is kept; only a matching one replaces a different one.
  if (command.lateReportAt !== null && (!matches || command.lateReportValue === command.requestedValue)) return;
  await tables.commands.update(
    { requestId: command.requestId },
    { lateReportAt: report.observedAt, lateReportValue: value },
  );
  notices.push({ requestId: command.requestId, kind: 'late' });
}
