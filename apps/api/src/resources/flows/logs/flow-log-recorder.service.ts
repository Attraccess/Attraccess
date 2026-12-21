import { Injectable, Logger, OnModuleDestroy, OnModuleInit, Optional } from '@nestjs/common';
import { ClusterService } from '../../../cluster/cluster.service';
import { Subject } from 'rxjs';
import {
  FlowLogRecordingDto,
  RECORDING_WINDOW_MINUTES,
  ResourceFlowLog,
  ResourceFlowLogType,
} from '../dto/flow-log.dto';

/** What is recorded: an entry without its flow's name, which the endpoints add from the flows' current names. */
export type RecordedFlowLog = Omit<ResourceFlowLog, 'flowName'>;

export type ResourceFlowLogEvent = { data: RecordedFlowLog | { keepalive: true } };

/**
 * Newest entries win once a buffer is full. Each flow has its own buffer, so one busy flow (a chatty device, say) cannot
 * push the entries of the flow being edited out; the recording as a whole is capped too.
 */
const MAX_ENTRIES_PER_FLOW = 2000;
const MAX_ENTRIES_PER_RECORDING = 10_000;
const MAX_PAYLOAD_CHARS = 8000;
/**
 * The input and output of a test in the flow editor are shown as a tree to pick values from, so they are cut much
 * later; still bounded, as they are held in memory.
 */
export const MAX_TEST_PAYLOAD_CHARS = 500_000;
/**
 * What the long entries of one test may hold in all. Past it, the test's entries are cut like ordinary ones, so a test
 * through many nodes with large data cannot fill the memory.
 */
export const MAX_TEST_RUN_PAYLOAD_CHARS = 4_000_000;
/** How many tests' use of that budget is remembered; the one used least recently is forgotten first. */
const MAX_TRACKED_TEST_RUNS = 100;
/** Test entries reach the editor wherever its live stream is connected: every instance records them. */
const TEST_LOG_BROADCAST = 'flows.test-log';
const SWEEP_INTERVAL_MS = 10_000;

/** Whose flows a recording covers: all flows of one resource, or all global flows. */
export type FlowLogOwner = { resourceId: number } | { resourceId: null };

/** One recording per owner, so a run that hops from one flow to another stays in one log. */
export type FlowLogKey = string;

export function flowLogKey(owner: { resourceId: number | null }): FlowLogKey {
  return owner.resourceId === null ? 'global' : `resource:${owner.resourceId}`;
}

export interface FlowLogInput {
  flowRunId: string;
  nodeId: string | null;
  /** The resource of a resource flow; null for global-flow nodes. */
  resourceId: number | null;
  flowId: number;
  type: ResourceFlowLogType;
  /** Only invoked while a recording is active, so idle flows never pay for serialization. */
  payload?: () => unknown;
  /** Set for the entries of a test in the flow editor; they are recorded even without a recording. */
  testRunId?: string;
}

interface Recording {
  startedAt: Date;
  expiresAt: Date;
  /** Oldest first, per flow. */
  logs: Map<number, RecordedFlowLog[]>;
  size: number;
}

/**
 * Flow logs are a debugging aid, not an audit trail: they are collected only
 * while someone works in the flow editor (the editor keeps the recording alive
 * with `keepAlive`), held in memory, and thrown away when the recording
 * expires {@link RECORDING_WINDOW_MINUTES} after the last renewal. Nothing reaches the database — one chatty
 * device used to write ~2M rows/day through the database.
 */
@Injectable()
export class FlowLogRecorderService implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(FlowLogRecorderService.name);
  private readonly recordings = new Map<FlowLogKey, Recording>();
  private readonly subjects = new Map<FlowLogKey, Subject<ResourceFlowLogEvent>>();
  /** Per test run, the payload characters its entries hold so far (see {@link MAX_TEST_RUN_PAYLOAD_CHARS}). */
  private readonly testPayloadChars = new Map<string, number>();
  private sweepInterval?: NodeJS.Timeout;
  // Seeded from the clock so ids keep increasing across API restarts: an open editor keeps the entries it
  // received before a restart, and the log viewer de-duplicates and orders entries by id.
  private nextId = Date.now();

  constructor(@Optional() private readonly cluster?: ClusterService) {}

  onModuleInit() {
    this.cluster?.bus.on(TEST_LOG_BROADCAST, (payload) => this.receiveTestLog(payload as RecordedFlowLog));
    // Doubles as SSE keep-alive and expiry sweep.
    this.sweepInterval = setInterval(() => {
      this.subjects.forEach((subject) => subject.next({ data: { keepalive: true } }));
      this.recordings.forEach((recording, key) => {
        if (recording.expiresAt.getTime() <= Date.now()) {
          this.expire(key);
        }
      });
    }, SWEEP_INTERVAL_MS);
  }

  onModuleDestroy() {
    if (this.sweepInterval) {
      clearInterval(this.sweepInterval);
    }
    this.subjects.forEach((subject) => subject.complete());
    this.subjects.clear();
    this.recordings.clear();
    this.testPayloadChars.clear();
  }

  /**
   * Starts a recording when none is active, otherwise only extends it. A renewal
   * never shortens a recording and never touches its start time or collected logs.
   */
  public keepAlive(owner: FlowLogOwner): FlowLogRecordingDto {
    const key = flowLogKey(owner);
    const now = Date.now();
    const windowEnd = new Date(now + RECORDING_WINDOW_MINUTES * 60_000);
    const recording = this.activeRecording(key);

    if (!recording) {
      this.recordings.set(key, { startedAt: new Date(now), expiresAt: windowEnd, logs: new Map(), size: 0 });
      this.logger.log(`Recording flow logs for ${key} until ${windowEnd.toISOString()}`);
    } else if (windowEnd.getTime() > recording.expiresAt.getTime()) {
      recording.expiresAt = windowEnd;
      this.logger.verbose(`Extended flow log recording for ${key} until ${windowEnd.toISOString()}`);
    }

    return this.getStatus(owner);
  }

  public getStatus(owner: FlowLogOwner): FlowLogRecordingDto {
    const recording = this.activeRecording(flowLogKey(owner));

    return {
      isRecording: !!recording,
      startedAt: recording?.startedAt ?? null,
      expiresAt: recording?.expiresAt ?? null,
    };
  }

  /** The collected logs, oldest first; only those of `flowIds` when given. */
  public getLogs(owner: FlowLogOwner, flowIds?: number[]): { recording: FlowLogRecordingDto; logs: RecordedFlowLog[] } {
    const recording = this.activeRecording(flowLogKey(owner));

    return {
      recording: {
        isRecording: !!recording,
        startedAt: recording?.startedAt ?? null,
        expiresAt: recording?.expiresAt ?? null,
      },
      logs: recording ? this.collect(recording, flowIds) : [],
    };
  }

  public isRecording(owner: FlowLogOwner): boolean {
    return !!this.activeRecording(flowLogKey(owner));
  }

  /** No-op unless a recording is active for the flow or the entry belongs to a test. Never throws. */
  public record(input: FlowLogInput): void {
    const key = flowLogKey(input);
    // A test is started from the editor, which wants to see it whether or not logging is on.
    const recording = input.testRunId ? this.ensureRecording(input) : this.activeRecording(key);
    if (!recording) {
      return;
    }

    const log: RecordedFlowLog = {
      id: this.nextId++,
      flowRunId: input.flowRunId,
      nodeId: input.nodeId,
      resourceId: input.resourceId,
      flowId: input.flowId,
      type: input.type,
      payload: this.serializePayload(input.payload, this.payloadLimit(input.testRunId)),
      createdAt: new Date(),
      ...(input.testRunId ? { testRunId: input.testRunId } : {}),
    };

    if (input.testRunId) this.spendTestBudget(input.testRunId, log.payload?.length ?? 0);
    this.append(recording, log);

    this.subjects.get(key)?.next({ data: log });
    if (input.testRunId) void this.cluster?.bus.broadcast(TEST_LOG_BROADCAST, log);
  }

  private ensureRecording(owner: { resourceId: number | null }): Recording | undefined {
    const key = flowLogKey(owner);
    if (!this.activeRecording(key)) this.keepAlive(owner.resourceId === null ? { resourceId: null } : owner);
    return this.activeRecording(key);
  }

  /** How long a payload may be: tests get long entries until their budget is spent. */
  private payloadLimit(testRunId: string | undefined): number {
    if (!testRunId) return MAX_PAYLOAD_CHARS;
    const left = MAX_TEST_RUN_PAYLOAD_CHARS - (this.testPayloadChars.get(testRunId) ?? 0);
    return Math.max(MAX_PAYLOAD_CHARS, Math.min(MAX_TEST_PAYLOAD_CHARS, left));
  }

  private spendTestBudget(testRunId: string, chars: number): void {
    const used = (this.testPayloadChars.get(testRunId) ?? 0) + chars;
    // Re-inserted, so the map's first key is the test used least recently.
    this.testPayloadChars.delete(testRunId);
    this.testPayloadChars.set(testRunId, used);
    if (this.testPayloadChars.size > MAX_TRACKED_TEST_RUNS) {
      this.testPayloadChars.delete(this.testPayloadChars.keys().next().value as string);
    }
  }

  /**
   * A test entry another instance recorded: the editor's live stream may be connected here. It is kept only in a
   * recording this instance already has, and otherwise only passed to a connected stream: the instance that ran the
   * test holds it.
   */
  private receiveTestLog(log: RecordedFlowLog): void {
    if (!log || typeof log !== 'object' || !log.testRunId) return;
    const key = flowLogKey(log);
    const recording = this.activeRecording(key);
    const subject = this.subjects.get(key);
    if (!recording && !subject) return;
    const received: RecordedFlowLog = { ...log, id: this.nextId++, createdAt: new Date(log.createdAt) };
    if (recording) this.append(recording, received);
    subject?.next({ data: received });
  }

  public subjectFor(owner: FlowLogOwner): Subject<ResourceFlowLogEvent> {
    const key = flowLogKey(owner);
    let subject = this.subjects.get(key);
    if (!subject) {
      subject = new Subject<ResourceFlowLogEvent>();
      this.subjects.set(key, subject);
    }
    return subject;
  }

  public releaseSubject(owner: FlowLogOwner): void {
    const key = flowLogKey(owner);
    const subject = this.subjects.get(key);
    if (subject && !subject.observed) {
      this.subjects.delete(key);
    }
  }

  private append(recording: Recording, log: RecordedFlowLog): void {
    let buffer = recording.logs.get(log.flowId);
    if (!buffer) {
      buffer = [];
      recording.logs.set(log.flowId, buffer);
    }
    buffer.push(log);
    recording.size++;
    if (buffer.length > MAX_ENTRIES_PER_FLOW) {
      buffer.shift();
      recording.size--;
    }
    if (recording.size > MAX_ENTRIES_PER_RECORDING) {
      // The busiest flow gives up its oldest entry.
      let largest = buffer;
      recording.logs.forEach((candidate) => {
        if (candidate.length > largest.length) largest = candidate;
      });
      largest.shift();
      recording.size--;
    }
  }

  /** The entries of `flowIds` (every flow when undefined), oldest first. */
  private collect(recording: Recording, flowIds: number[] | undefined): RecordedFlowLog[] {
    const buffers = flowIds
      ? flowIds.flatMap((flowId) => recording.logs.get(flowId) ?? [])
      : [...recording.logs.values()].flat();
    return buffers.sort((a, b) => a.id - b.id);
  }

  private activeRecording(key: FlowLogKey): Recording | undefined {
    const recording = this.recordings.get(key);
    if (!recording) {
      return undefined;
    }

    if (recording.expiresAt.getTime() <= Date.now()) {
      this.expire(key);
      return undefined;
    }

    return recording;
  }

  private expire(key: FlowLogKey): void {
    if (this.recordings.delete(key)) {
      this.logger.log(`Flow log recording for ${key} expired, collected logs discarded`);
    }
  }

  private serializePayload(payload: (() => unknown) | undefined, maxChars: number): string | undefined {
    if (!payload) {
      return undefined;
    }

    try {
      const serialized = JSON.stringify(payload());
      if (serialized === undefined) {
        return undefined;
      }
      return serialized.length > maxChars ? `${serialized.slice(0, maxChars)}…[truncated]` : serialized;
    } catch (error) {
      this.logger.debug(`Failed to serialize flow log payload: ${error.message}`);
      return undefined;
    }
  }
}
