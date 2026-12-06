// The state transition rules as pure functions over one state row. No I/O, so every rule is unit-testable.
//
// Terms: a *request* is what Attraccess asked for; *accepted* only means the device took the command (protocol
// acceptance) and is never physical completion; *reported* is what the device told us. `confirmed` is derived: a report
// equal to the requested value that arrived after the request and resolved the accepted command. A timeout of a
// physical command is `uncertain`: it is never retried automatically and never turned into success or failure, also
// not by a later report. A value found by reconciliation or priming (`reconciled`) never resolves a command.
//
// "After the request" compares the plugin's own clock on both sides (`received_at` against `requested_at`), so a
// sidecar or device clock that runs behind cannot hide a confirmation.
import type { CommandState, MatterEndpointState, StateQuality, StateSource } from './entities';

export const DEFAULT_STALE_AFTER_MS = 600_000;

export type Report = {
  value: unknown;
  observedAt: string;
  source: StateSource;
  fault?: { code: string; message: string };
  /** The subscription's maximum interval; staleness becomes twice that. */
  maxIntervalSec?: number;
  /**
   * The value was not watched as it changed: a subscription's first (priming) report or a reconciliation snapshot. A
   * difference to the stored value is recorded as "changed while not observed", never as an external change.
   */
  reconciled?: boolean;
};

export type OutcomeInput = {
  outcome: Exclude<CommandState, 'none'>;
  acceptedAt: string | null;
  reportedAt: string | null;
};

export function emptyState(endpointRef: string, stateKey: string, id: string, now: string): MatterEndpointState {
  return {
    id,
    endpointRef,
    stateKey,
    reportedValue: null,
    reportedAt: null,
    receivedAt: null,
    source: null,
    quality: null,
    staleAfterMs: DEFAULT_STALE_AFTER_MS,
    requestedValue: null,
    requestedAt: null,
    requestedBy: null,
    requestId: null,
    correlationId: null,
    commandState: 'none',
    acceptedAt: null,
    commandReportedAt: null,
    externalChangeAt: null,
    externalChangeValue: null,
    changedWhileUnobservedAt: null,
    counterEvent: null,
    faultCode: null,
    faultMessage: null,
    faultAt: null,
    updatedAt: now,
  };
}

/** JSON with sorted object keys, so equal values compare equal however they were produced. */
export function canonicalJson(value: unknown): string {
  if (value === undefined) return 'null';
  if (value === null || typeof value !== 'object') return JSON.stringify(value);
  if (Array.isArray(value)) return `[${value.map(canonicalJson).join(',')}]`;
  const entries = Object.keys(value as Record<string, unknown>)
    .sort()
    .map((key) => `${JSON.stringify(key)}:${canonicalJson((value as Record<string, unknown>)[key])}`);
  return `{${entries.join(',')}}`;
}

const time = (iso: string | null) => (iso === null ? Number.NaN : Date.parse(iso));

/** A command that has been sent and whose result is not known yet. */
const isPending = (state: CommandState) => state === 'requested' || state === 'accepted';
/** The accepted command that a report equal to its requested value resolves; or one waiting for that report. */
const isResolvable = (state: CommandState) => state === 'accepted';

export function applyRequest(
  row: MatterEndpointState,
  request: {
    value: unknown;
    requestedAt: string;
    requestedBy: number | null;
    requestId: string;
    correlationId: string | null;
  },
): MatterEndpointState {
  return {
    ...row,
    requestedValue: canonicalJson(request.value),
    requestedAt: request.requestedAt,
    requestedBy: request.requestedBy,
    requestId: request.requestId,
    correlationId: request.correlationId,
    commandState: 'requested',
    acceptedAt: null,
    commandReportedAt: null,
    updatedAt: request.requestedAt,
  };
}

const OUTCOME_RANK: Record<Exclude<CommandState, 'none'>, number> = {
  requested: 0,
  accepted: 1,
  uncertain: 4,
  reported: 4,
  failed: 4,
};

/** True when `next` may replace `current`: outcomes only move forward, and uncertain, reported and failed are final. */
export function outcomeAdvances(current: string | null, next: Exclude<CommandState, 'none'>): boolean {
  if (current === null || !(current in OUTCOME_RANK)) return true;
  const from = OUTCOME_RANK[current as Exclude<CommandState, 'none'>];
  const to = OUTCOME_RANK[next];
  return to > from || (to === from && to < 4 && next !== current);
}

/** Applies a command outcome to the state row of the key the command targeted, if that command is still current. */
export function applyOutcome(
  row: MatterEndpointState,
  requestId: string,
  input: OutcomeInput,
  now: string,
): MatterEndpointState {
  if (row.requestId !== requestId || !outcomeAdvances(row.commandState, input.outcome)) return row;
  const next: MatterEndpointState = {
    ...row,
    commandState: input.outcome,
    acceptedAt: input.acceptedAt ?? row.acceptedAt,
    commandReportedAt: input.reportedAt ?? row.commandReportedAt,
    updatedAt: now,
  };
  // The device may report the new value before its answer to the invoke arrives: that report is the confirmation.
  if (input.outcome === 'accepted' && row.commandReportedAt !== null && row.reportedValue === row.requestedValue) {
    next.commandState = 'reported';
  }
  return next;
}

/**
 * Applies a device report. Returns `null` when it is ignored: older than what is stored (out-of-order delivery) or an
 * exact duplicate.
 *
 * A fault report sets the quality and the fault but keeps the last good value with its times: a fault is not a value
 * the device took, so it neither resolves a command nor counts as an external change, and the value does not become
 * fresher by it. The next good report clears the fault.
 */
export function applyReport(row: MatterEndpointState, report: Report, receivedAt: string): MatterEndpointState | null {
  const value = canonicalJson(report.value);
  const seen = [row.reportedAt, row.faultAt].filter((at): at is string => at !== null).map(time);
  if (seen.length > 0) {
    const latest = Math.max(...seen);
    const observed = time(report.observedAt);
    if (observed < latest) return null;
    const duplicate = report.fault
      ? row.faultCode === report.fault.code && time(row.faultAt) === observed
      : row.faultCode === null && value === row.reportedValue;
    if (observed === latest && duplicate) return null;
  }

  const staleAfterMs = report.maxIntervalSec ? report.maxIntervalSec * 2_000 : row.staleAfterMs;
  if (report.fault) {
    return {
      ...row,
      source: report.source,
      quality: 'fault' satisfies StateQuality,
      faultCode: report.fault.code,
      faultMessage: report.fault.message,
      faultAt: report.observedAt,
      staleAfterMs,
      updatedAt: receivedAt,
    };
  }

  const next: MatterEndpointState = {
    ...row,
    reportedValue: value,
    reportedAt: report.observedAt,
    receivedAt,
    source: report.source,
    quality: 'good' satisfies StateQuality,
    faultCode: null,
    faultMessage: null,
    faultAt: null,
    staleAfterMs,
    updatedAt: receivedAt,
  };

  // A live report equal to the requested value after the request: our command's effect, as far as anyone can tell.
  const matches =
    !report.reconciled &&
    row.requestedValue !== null &&
    row.requestedAt !== null &&
    time(receivedAt) >= time(row.requestedAt) &&
    value === row.requestedValue;
  const differs = row.reportedValue !== null && row.reportedValue !== value;
  // An observed change replaces a value that was found changed while unobserved, whatever caused it.
  if (differs && !report.reconciled) next.changedWhileUnobservedAt = null;
  if (matches && isResolvable(row.commandState)) {
    next.commandState = 'reported';
    next.commandReportedAt = report.observedAt;
    return next;
  }
  // Not accepted yet: remembered, so the acceptance can resolve it. A later different value withdraws it.
  if (row.commandState === 'requested' && !report.reconciled) {
    next.commandReportedAt = matches ? report.observedAt : null;
  }
  if (differs) {
    if (report.reconciled) {
      // Found changed after a period nobody observed: when and by whom is unknown, so it is no transition.
      next.changedWhileUnobservedAt = receivedAt;
    } else if (!isPending(row.commandState) && !(row.commandState === 'uncertain' && matches)) {
      // Nothing of ours is in flight (or it already settled): somebody or something else changed the device. The
      // requested value arriving late after an uncertain command may be that command's own effect.
      next.externalChangeAt = report.observedAt;
      next.externalChangeValue = value;
    }
  }
  return next;
}

export type StateEntryView = {
  stateKey: string;
  reported: {
    value: unknown;
    observedAt: string | null;
    receivedAt: string | null;
    source: StateSource | null;
    quality: StateQuality | null;
  };
  freshness: 'fresh' | 'stale' | 'unknown';
  staleAfterMs: number;
  requested: {
    value: unknown;
    requestedAt: string | null;
    requestedBy: number | null;
    requestId: string | null;
    correlationId: string | null;
  };
  command: { state: CommandState; acceptedAt: string | null; reportedAt: string | null };
  /**
   * True only when a report equal to the requested value arrived after the request and resolved the command, and no
   * external change happened since.
   */
  confirmed: boolean;
  externalChange: { at: string; value: unknown } | null;
  /** A reconciliation found the value changed while the device was not observed; when and by whom is unknown. */
  changedWhileUnobserved: { at: string } | null;
  fault: { code: string; message: string; at: string } | null;
  uncertainActuation: boolean;
};

const parse = (text: string | null): unknown => (text === null ? null : (JSON.parse(text) as unknown));

/**
 * What the node's health says about its values at read time. A Matter subscription reports every change, so while it
 * is alive an unchanged value is still current: `confirmedAt` is the last sign of life of that subscription. A node
 * that may sleep is allowed its whole silence window (`windowMs`) before its values count as stale.
 */
export type NodeLiveness = { confirmedAt: string | null; windowMs: number | null };

export function freshnessOf(
  row: MatterEndpointState,
  now: number,
  liveness: NodeLiveness | null = null,
): StateEntryView['freshness'] {
  if (row.reportedAt === null) return 'unknown';
  const confirmed = liveness?.confirmedAt ? Date.parse(liveness.confirmedAt) : 0;
  const observed = Math.max(Date.parse(row.reportedAt), confirmed);
  const allowed = Math.max(row.staleAfterMs, liveness?.windowMs ?? 0);
  return now - observed > allowed ? 'stale' : 'fresh';
}

/** Freshness is computed here, at read time, from the observation time, `staleAfterMs` and the node's liveness. */
export function toView(
  row: MatterEndpointState,
  now: number = Date.now(),
  liveness: NodeLiveness | null = null,
): StateEntryView {
  const confirmed =
    row.commandState === 'reported' &&
    row.requestedValue !== null &&
    row.requestedAt !== null &&
    row.receivedAt !== null &&
    row.reportedValue === row.requestedValue &&
    Date.parse(row.receivedAt) >= Date.parse(row.requestedAt) &&
    // A manual switch back to the requested value is an external change, not our confirmation.
    !(time(row.externalChangeAt) > time(row.commandReportedAt));
  return {
    stateKey: row.stateKey,
    reported: {
      value: parse(row.reportedValue),
      observedAt: row.reportedAt,
      receivedAt: row.receivedAt,
      source: row.source,
      quality: row.quality,
    },
    freshness: freshnessOf(row, now, liveness),
    staleAfterMs: row.staleAfterMs,
    requested: {
      value: parse(row.requestedValue),
      requestedAt: row.requestedAt,
      requestedBy: row.requestedBy,
      requestId: row.requestId,
      correlationId: row.correlationId,
    },
    command: { state: row.commandState, acceptedAt: row.acceptedAt, reportedAt: row.commandReportedAt },
    confirmed,
    externalChange: row.externalChangeAt ? { at: row.externalChangeAt, value: parse(row.externalChangeValue) } : null,
    changedWhileUnobserved: row.changedWhileUnobservedAt ? { at: row.changedWhileUnobservedAt } : null,
    fault:
      row.faultCode && row.faultAt ? { code: row.faultCode, message: row.faultMessage ?? '', at: row.faultAt } : null,
    uncertainActuation: row.commandState === 'uncertain',
  };
}
