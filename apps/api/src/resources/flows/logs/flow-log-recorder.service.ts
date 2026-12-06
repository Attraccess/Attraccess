import { Injectable, Logger, OnModuleDestroy, OnModuleInit } from '@nestjs/common';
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
 * Newest entries win once a buffer is full. Each flow has its own buffer, so one busy flow (an MQTT one, say) cannot
 * push the entries of the flow being edited out; the recording as a whole is capped too.
 */
const MAX_ENTRIES_PER_FLOW = 2000;
const MAX_ENTRIES_PER_RECORDING = 10_000;
const MAX_PAYLOAD_CHARS = 8000;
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
 * MQTT device used to write ~2M rows/day through the database.
 */
@Injectable()
export class FlowLogRecorderService implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(FlowLogRecorderService.name);
  private readonly recordings = new Map<FlowLogKey, Recording>();
  private readonly subjects = new Map<FlowLogKey, Subject<ResourceFlowLogEvent>>();
  private sweepInterval?: NodeJS.Timeout;
  // Seeded from the clock so ids keep increasing across API restarts: an open editor keeps the entries it
  // received before a restart, and the log viewer de-duplicates and orders entries by id.
  private nextId = Date.now();

  onModuleInit() {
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

  /** No-op unless a recording is active for the flow. Never throws. */
  public record(input: FlowLogInput): void {
    const key = flowLogKey(input);
    const recording = this.activeRecording(key);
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
      payload: this.serializePayload(input.payload),
      createdAt: new Date(),
    };

    this.append(recording, log);

    this.subjects.get(key)?.next({ data: log });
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

  private serializePayload(payload?: () => unknown): string | undefined {
    if (!payload) {
      return undefined;
    }

    try {
      const serialized = JSON.stringify(payload());
      if (serialized === undefined) {
        return undefined;
      }
      return serialized.length > MAX_PAYLOAD_CHARS
        ? `${serialized.slice(0, MAX_PAYLOAD_CHARS)}…[truncated]`
        : serialized;
    } catch (error) {
      this.logger.debug(`Failed to serialize flow log payload: ${error.message}`);
      return undefined;
    }
  }
}
