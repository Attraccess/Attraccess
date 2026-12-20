import type { ResourceFlowLog } from '@attraccess/react-query-client';

// The values of ResourceFlowLogType, written out: tests mock the client module wholesale.
const STARTED = 'node.processing.started';
const COMPLETED = 'node.processing.completed';
const FAILED = 'node.processing.failed';

/** What one node received and gave in a run: a test of this page, a "Load input data" test, or a recorded run. */
export interface NodeRunData {
  /** What the node received. Undefined when its log payload was cut off (`truncated`) or did not arrive. */
  input?: unknown;
  /** What the node gave; for a failed node the error payload (`{ error, failureKind, ... }`). */
  output?: unknown;
  /** When the newest log entry of the node in that run was written (ISO date). */
  at?: string;
  source: 'test' | 'loadInput' | 'recorded';
  /** Undefined while the node still runs. `stopped`: the "Load input data" run stopped before this node. */
  status?: 'completed' | 'failed' | 'stopped';
  /** A payload was too long for the log and was cut off, so its value is missing here. */
  truncated?: boolean;
}

/** The marker the API appends to a payload over its size limit; such a payload is no longer valid JSON. */
const TRUNCATED_MARKER = '…[truncated]';

function parsePayload(raw: string | undefined): { value?: Record<string, unknown>; truncated: boolean } {
  if (raw === undefined) return { truncated: false };
  if (raw.endsWith(TRUNCATED_MARKER)) return { truncated: true };
  try {
    const value = JSON.parse(raw) as unknown;
    return {
      value: value && typeof value === 'object' ? (value as Record<string, unknown>) : undefined,
      truncated: false,
    };
  } catch {
    return { truncated: true };
  }
}

function applyLog(entry: NodeRunData, log: ResourceFlowLog): NodeRunData {
  const { value, truncated } = parsePayload(log.payload);
  const next: NodeRunData = { ...entry, at: log.createdAt, truncated: entry.truncated || truncated || undefined };
  switch (log.type as string) {
    case STARTED:
      next.input = value?.input;
      if (value?.stoppedBeforeNode === true) {
        next.status = 'stopped';
        if (next.source === 'test') next.source = 'loadInput';
      }
      return next;
    case COMPLETED:
      return { ...next, output: value?.output, status: 'completed' };
    case FAILED:
      return { ...next, output: value, status: 'failed' };
    default:
      return entry;
  }
}

const NODE_LOG_TYPES: ReadonlySet<string> = new Set([STARTED, COMPLETED, FAILED]);

export interface NodeRunDataByNode {
  /** Per node, its data in the newest test of this page. */
  test: ReadonlyMap<string, NodeRunData>;
  /** Per node, its data in the newest recorded run (not a test) it took part in. */
  recorded: ReadonlyMap<string, NodeRunData>;
}

/** Collects, from live log entries (oldest first), what each node of one flow received and gave. */
export function collectNodeRunData(
  logs: readonly ResourceFlowLog[],
  flowId: number,
  testRunId: string | null,
): NodeRunDataByNode {
  const test = new Map<string, NodeRunData>();
  const recorded = new Map<string, NodeRunData>();
  const recordedRunOf = new Map<string, string>();
  for (const log of logs) {
    if (log.flowId !== flowId || !log.nodeId || !NODE_LOG_TYPES.has(log.type)) continue;
    if (log.testRunId) {
      if (log.testRunId !== testRunId) continue;
      test.set(log.nodeId, applyLog(test.get(log.nodeId) ?? { source: 'test' }, log));
      continue;
    }
    // A newer run of the node replaces what an older one left.
    const sameRun = recordedRunOf.get(log.nodeId) === log.flowRunId;
    recordedRunOf.set(log.nodeId, log.flowRunId);
    recorded.set(log.nodeId, applyLog((sameRun && recorded.get(log.nodeId)) || { source: 'recorded' }, log));
  }
  return { test, recorded };
}
