import type { ResourceFlowLog, ResourceFlowLogType } from '@attraccess/react-query-client';

// The values of ResourceFlowLogType, written out: several tests mock the client module wholesale, without the enum.
// The types tie each value to its enum member, so a renamed value fails the typecheck.
const STARTED: `${ResourceFlowLogType.NODE_PROCESSING_STARTED}` = 'node.processing.started';
const COMPLETED: `${ResourceFlowLogType.NODE_PROCESSING_COMPLETED}` = 'node.processing.completed';
const FAILED: `${ResourceFlowLogType.NODE_PROCESSING_FAILED}` = 'node.processing.failed';

/** What one node received and gave in a run: a test of this page, a "Load input data" test, or a recorded run. */
export interface NodeRunData {
  /** What the node received. Undefined when its log payload was cut off (`inputTruncated`) or did not arrive. */
  input?: unknown;
  /** What the node gave; for a failed node the error payload (`{ error, failureKind, ... }`). */
  output?: unknown;
  /** When the newest log entry of the node in that run was written (ISO date). */
  at?: string;
  source: 'test' | 'loadInput' | 'recorded';
  /** Undefined while the node still runs. `stopped`: the "Load input data" run stopped before this node. */
  status?: 'completed' | 'failed' | 'stopped';
  /** The input was too long for the log and was cut off, so its value is missing here. */
  inputTruncated?: boolean;
  /** The JSON text of a cut-off input, up to the cut, as the log kept it. */
  inputText?: string;
  /** The output (or error payload) was too long for the log and was cut off. */
  outputTruncated?: boolean;
  /** The JSON text of a cut-off output (or error payload), up to the cut. */
  outputText?: string;
}

/** The marker the API appends to a payload over its size limit; such a payload is no longer valid JSON. */
const TRUNCATED_MARKER = '…[truncated]';
/** How a "Load input data" payload starts; it comes first, so a cut payload still says so. */
const STOPPED_PREFIX = '{"stoppedBeforeNode":true,';

interface ParsedPayload {
  value?: Record<string, unknown>;
  truncated: boolean;
  /** The text of a cut-off payload, without the marker. */
  text?: string;
}

function parsePayload(raw: string | undefined): ParsedPayload {
  if (raw === undefined) return { truncated: false };
  if (raw.endsWith(TRUNCATED_MARKER)) return { truncated: true, text: raw.slice(0, -TRUNCATED_MARKER.length) };
  try {
    const value = JSON.parse(raw) as unknown;
    return {
      value: value && typeof value === 'object' ? (value as Record<string, unknown>) : undefined,
      truncated: false,
    };
  } catch {
    return { truncated: true, text: raw };
  }
}

// Log entries never change once received; each payload is parsed once, however often the list is read again.
const parsedPayloads = new WeakMap<ResourceFlowLog, ParsedPayload>();
function parsedPayloadOf(log: ResourceFlowLog): ParsedPayload {
  let parsed = parsedPayloads.get(log);
  if (!parsed) {
    parsed = parsePayload(log.payload);
    parsedPayloads.set(log, parsed);
  }
  return parsed;
}

/** The cut text of a `{"<key>": …}` payload without its wrapper (and the stop flag), so it starts at the value. */
function unwrap(text: string, key: string): string {
  const body = text.startsWith(STOPPED_PREFIX) ? `{${text.slice(STOPPED_PREFIX.length)}` : text;
  const prefix = `{"${key}":`;
  return body.startsWith(prefix) ? body.slice(prefix.length) : text;
}

function applyLog(entry: NodeRunData, log: ResourceFlowLog): NodeRunData {
  const { value, truncated, text } = parsedPayloadOf(log);
  const at = log.createdAt;
  switch (log.type as string) {
    case STARTED: {
      // A new start replaces what an earlier start of the node in this run left, output included.
      const stopped = value?.stoppedBeforeNode === true || (text !== undefined && text.startsWith(STOPPED_PREFIX));
      return {
        source: stopped && entry.source === 'test' ? 'loadInput' : entry.source,
        at,
        input: value?.input,
        ...(stopped && { status: 'stopped' as const }),
        ...(truncated && { inputTruncated: true, inputText: unwrap(text ?? '', 'input') }),
      };
    }
    case COMPLETED:
    case FAILED: {
      const failed = (log.type as string) === FAILED;
      const next: NodeRunData = {
        ...entry,
        at,
        output: failed ? value : value?.output,
        status: failed ? 'failed' : 'completed',
      };
      // Whether the output was cut is a matter of this entry alone, never of an earlier one.
      delete next.outputTruncated;
      delete next.outputText;
      if (truncated) {
        next.outputTruncated = true;
        next.outputText = failed ? (text ?? '') : unwrap(text ?? '', 'output');
      }
      return next;
    }
    default:
      return entry;
  }
}

const NODE_LOG_TYPES: ReadonlySet<string> = new Set([STARTED, COMPLETED, FAILED]);

export interface NodeRunDataByNode {
  /** Per node, its data in the newest test of this page. */
  test: ReadonlyMap<string, NodeRunData>;
  /** The test `test` belongs to; null before the first test. */
  testRunId?: string | null;
  /**
   * Per node, its data in the earlier tests of this page (the newer test wins): shown until the newest test has data
   * for the node, so a new test ("Reload input data") does not wipe what the page showed while it waits. Dropped once
   * the newest test has finished: a node it did not reach then shows its recorded run, never an older test's data.
   */
  earlierTests?: ReadonlyMap<string, NodeRunData>;
  /** Per node, its data in the newest recorded run (not a test) it took part in. */
  recorded: ReadonlyMap<string, NodeRunData>;
}

/** The data of a node: the newest test of this page wins over earlier tests, and they over the newest recorded run. */
export const runDataOf = (byNode: NodeRunDataByNode, nodeId: string): NodeRunData | undefined =>
  byNode.test.get(nodeId) ?? byNode.earlierTests?.get(nodeId) ?? byNode.recorded.get(nodeId);

const NO_DATA: ReadonlyMap<string, NodeRunData> = new Map();

/**
 * What earlier tests leave for the call with `testRunId`: on a new test, the last one's data joins them; nothing once
 * that test has finished.
 */
function earlierTestsOf(previous: NodeRunDataByNode | undefined, testRunId: string | null, testFinished: boolean) {
  if (testFinished) return NO_DATA;
  const earlier = previous?.earlierTests ?? NO_DATA;
  if (!previous || (previous.testRunId ?? null) === testRunId || previous.test.size === 0) return earlier;
  const merged = new Map(earlier);
  for (const [nodeId, entry] of previous.test) merged.set(nodeId, entry);
  return merged;
}

const KEYS: ReadonlyArray<keyof NodeRunData> = [
  'input',
  'output',
  'at',
  'source',
  'status',
  'inputTruncated',
  'inputText',
  'outputTruncated',
  'outputText',
];
const sameEntry = (a: NodeRunData, b: NodeRunData) => KEYS.every((key) => a[key] === b[key]);

/** The new entries, but each one that did not change keeps its previous object; an unchanged map stays itself. */
function shareUnchanged(
  next: Map<string, NodeRunData>,
  previous: ReadonlyMap<string, NodeRunData> | undefined,
): ReadonlyMap<string, NodeRunData> {
  if (!previous) return next;
  let changed = next.size !== previous.size;
  for (const [nodeId, entry] of next) {
    const old = previous.get(nodeId);
    if (old && sameEntry(old, entry)) next.set(nodeId, old);
    else changed = true;
  }
  return changed ? next : previous;
}

/**
 * Collects, from live log entries (oldest first), what each node of one flow received and gave. With `previous`
 * (the result of the last call), entries that did not change keep their objects, and an unchanged result is
 * `previous` itself, so readers of a node re-render only when its data changed; when `testRunId` is a new test, the
 * data of the test before it is kept as `earlierTests` until `testFinished` says the new test has finished.
 */
export function collectNodeRunData(
  logs: readonly ResourceFlowLog[],
  flowId: number,
  testRunId: string | null,
  previous?: NodeRunDataByNode,
  testFinished = false,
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
  const earlierTests = earlierTestsOf(previous, testRunId, testFinished);
  const sameTest = (previous?.testRunId ?? null) === testRunId;
  const sharedTest = shareUnchanged(test, sameTest ? previous?.test : undefined);
  const sharedRecorded = shareUnchanged(recorded, previous?.recorded);
  if (
    previous &&
    sameTest &&
    sharedTest === previous.test &&
    earlierTests === previous.earlierTests &&
    sharedRecorded === previous.recorded
  ) {
    return previous;
  }
  return { test: sharedTest, testRunId, earlierTests, recorded: sharedRecorded };
}
