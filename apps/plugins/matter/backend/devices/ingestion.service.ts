import {
  commandOutcomePayloadSchema,
  deviceEventPayloadSchema,
  deviceStatePayloadSchema,
  nodeHealthSchema,
  type DeviceEventPayload,
} from '@attraccess/matter-contract';
import type { PluginContext } from '@attraccess/plugins-backend-sdk';
import { Inject, Injectable, Optional, type OnModuleDestroy, type OnModuleInit } from '@nestjs/common';
import type { ReconciliationReason, StreamEvent } from '../client/event-stream';
import type { ReconciliationTrigger } from '../connection/audit';
import { MatterConnectionService } from '../connection/connection.service';
import { MatterFabricService } from '../fabric/fabric.service';
import { PLUGIN_CONTEXT } from '../plugin-context';
import { matterStorage } from '../plugin-storage/access';
import { MatterDeviceEventService, type DeviceStreamEvent } from './device-events.service';
import { isCommissionedFabrics } from './history-entries';
import { STREAM_POSITION_ROW_ID } from './entities';
import { MatterReconciliationService } from './reconciliation.service';
import { MatterStateService, type StateEvent } from './state.service';

/** Events waiting to be applied. Beyond this, new events are dropped and counted, so memory stays bounded. */
export const MAX_PENDING_EVENTS = 10_000;
/** Events applied per serialized transaction: one commit per burst instead of one per report. */
export const INGEST_BATCH_SIZE = 200;

/**
 * Connects the sidecar connection to the device model: reconciliation triggers (connected, reconciliation required,
 * successful commissioning) and event-stream ingestion. Nothing runs on a timer. Events are applied in order, in
 * batches, and never wait for or write audit entries.
 */
@Injectable()
export class MatterIngestionService implements OnModuleInit, OnModuleDestroy {
  private readonly unsubscribe: (() => void)[] = [];
  private readonly pending: Pending[] = [];
  private draining: Promise<void> | undefined;
  /** The position of the newest event that needs no storing (or was stored); persisted with the next batch. */
  private lastCursor: string | null = null;
  private warnedFull = false;
  /** Events received but not applied (dropped from a full queue, failed to store): they are recovered by a read. */
  private missed: DeviceEventPayload[] = [];
  private missedAny = false;

  constructor(
    @Inject(PLUGIN_CONTEXT) private readonly context: PluginContext,
    @Inject(MatterConnectionService) private readonly connectionService: MatterConnectionService,
    @Inject(MatterReconciliationService) private readonly reconciliation: MatterReconciliationService,
    @Inject(MatterStateService) private readonly state: MatterStateService,
    // Settles whether the fabric needs recovery first: while it does, the device records are not reconciled with a
    // sidecar the plugin has not accepted.
    @Optional() @Inject(MatterFabricService) private readonly fabric?: MatterFabricService,
    @Optional() @Inject(MatterDeviceEventService) private readonly deviceEvents?: MatterDeviceEventService,
  ) {}

  onModuleInit(): void {
    const connection = this.connectionService.connection;
    this.unsubscribe.push(
      connection.onStateChange((status) => {
        if (status.state !== 'connected') return;
        this.reconcile('connect');
        // After a fresh start (another sidecar process, an expired cursor) the stream begins at the sidecar's head.
        // Storing it now lets a plugin restart resume there instead of reading that stream as foreign until the next
        // event. Only with nothing pending: every event up to the stream's cursor has then been applied.
        const cursor = connection.streamCursor();
        if (cursor !== null && this.pending.length === 0 && !this.draining) void this.storeCursor(cursor);
      }),
      connection.onReconciliationRequired((reason) => {
        // Recorded before anything else: the reconnect stores the new stream's head as the cursor, and a run that is
        // skipped or interrupted must not forget that every node's events since its last one may have been missed.
        void (this.deviceEvents?.markUnobserved() ?? Promise.resolve())
          .catch(() => this.context.logger.warn?.('Matter nodes could not be marked for event recovery.'))
          .finally(() => this.reconcile(triggerFor(reason)));
      }),
      connection.onEvent((event) => this.enqueue(event)),
    );
    if (this.deviceEvents) {
      this.unsubscribe.push(
        this.deviceEvents.onReconcileNeeded((trigger, nodeRefs) => this.reconcile(trigger, nodeRefs)),
      );
    }
    // Already connected before this service started.
    if (connection.status().state === 'connected') this.reconcile('connect');
  }

  onModuleDestroy(): void {
    for (const stop of this.unsubscribe.splice(0)) stop();
  }

  /** Resolves when every event received so far has been applied. */
  async idle(): Promise<void> {
    while (this.draining) await this.draining;
  }

  private reconcile(trigger: ReconciliationTrigger, nodeRefs?: readonly string[]): void {
    const settled = this.fabric ? this.fabric.detect('connect').catch(() => null) : Promise.resolve(null);
    void settled
      .then((mismatch) => (mismatch === null ? this.reconciliation.request(null, { trigger, nodeRefs }) : undefined))
      .catch(() => this.context.logger.warn?.('Matter reconciliation could not be started.'));
  }

  private enqueue(streamEvent: StreamEvent): void {
    const { event, cursor } = streamEvent;
    if (event.type === 'commissioning.progress') {
      // A node that was just commissioned shows up in the inventory.
      if ((event.payload as { state?: unknown }).state === 'succeeded') this.reconcile('commissioned');
      this.lastCursor = cursor;
      return;
    }
    const receivedAt = new Date().toISOString();
    const parsed = parseEvent(event.type, event.payload, receivedAt);
    if (!parsed) {
      this.lastCursor = cursor;
      return;
    }
    if (this.pending.length >= MAX_PENDING_EVENTS) {
      this.state.stats.dropped += 1;
      this.noteMissed(parsed.device ? [parsed.device] : []);
      if (!this.warnedFull) {
        this.warnedFull = true;
        this.context.logger.warn?.('Matter events arrive faster than they can be stored; some were dropped.');
      }
      return;
    }
    // Stamped now: the batch may wait behind other writes, and "received after the request" must hold for the event.
    this.pending.push({ ...parsed, cursor });
    this.draining ??= this.drain();
  }

  /**
   * Stores the stream position after the batch that reached it was applied, so a restarted plugin resumes there (B1).
   * Applying is idempotent, so a crash between the batch and this write only replays that batch.
   */
  private async storeCursor(cursor: string | null): Promise<void> {
    const position = cursor ?? this.lastCursor;
    if (position === null) return;
    try {
      await matterStorage(this.context).tables.streamPosition.upsert(
        { id: STREAM_POSITION_ROW_ID, cursor: position, updatedAt: new Date().toISOString() },
        { conflictOn: ['id'] },
      );
    } catch {
      this.context.logger.debug?.('The Matter event stream position could not be stored.');
    }
  }

  /**
   * The cursor moved past events that were not applied, so a restart would not replay them: the nodes' events are
   * read again from the lowest one missed, and the values come back with the snapshot of a reconciliation.
   */
  private noteMissed(items: readonly DeviceStreamEvent[]): void {
    this.missedAny = true;
    for (const item of items) if (item.type === 'device.event') this.missed.push(item.payload);
  }

  private async recoverMissed(): Promise<void> {
    if (!this.missedAny) return;
    this.missedAny = false;
    const events = this.missed.splice(0);
    try {
      if (events.length > 0 && this.deviceEvents) await this.deviceEvents.markMissed(events);
    } catch {
      this.context.logger.warn?.('Matter nodes could not be marked for event recovery.');
    }
    this.reconcile('missed_sequence');
  }

  private async drain(): Promise<void> {
    try {
      while (this.pending.length > 0) {
        const batch = this.pending.splice(0, INGEST_BATCH_SIZE);
        const state = batch.flatMap((item) => (item.state ? [item.state] : []));
        try {
          await this.state.ingest(state);
        } catch {
          this.context.logger.warn?.('A batch of Matter events could not be applied to the device state.');
          this.noteMissed([]);
        }
        // After the state: an outcome's history entry follows the state it resolved.
        const device = batch.flatMap((item) => (item.device ? [item.device] : []));
        if (device.length > 0 && this.deviceEvents) {
          const failed = await this.deviceEvents.ingest(device);
          if (failed.length > 0) this.noteMissed(failed);
        }
        // Marked before the cursor moves past them: a crash in between must not forget them.
        await this.recoverMissed();
        await this.storeCursor(batch[batch.length - 1]?.cursor ?? null);
      }
    } finally {
      // In the same tick as the empty-queue check, so an event enqueued right after it starts a new drain.
      this.draining = undefined;
      this.warnedFull = false;
    }
  }
}

/** One stream event, split by the services that apply it. `cursor` is its stream position. */
type Pending = { state?: StateEvent; device?: DeviceStreamEvent; cursor: string };

function parseEvent(type: string, payload: unknown, receivedAt: string): Omit<Pending, 'cursor'> | null {
  if (type === 'device.state') {
    const parsed = deviceStatePayloadSchema.safeParse(payload);
    if (!parsed.success) return null;
    const state = { type, payload: parsed.data, receivedAt } as const;
    // The fabric count also tells the Actuation History about other administrators.
    return isCommissionedFabrics(parsed.data) ? { state, device: state } : { state };
  }
  if (type === 'command.outcome') {
    const parsed = commandOutcomePayloadSchema.safeParse(payload);
    return parsed.success
      ? { state: { type, payload: parsed.data, receivedAt }, device: { type, payload: parsed.data, receivedAt } }
      : null;
  }
  if (type === 'device.event') {
    const parsed = deviceEventPayloadSchema.safeParse(payload);
    return parsed.success ? { device: { type, payload: parsed.data, receivedAt } } : null;
  }
  if (type === 'subscription.report') {
    const parsed = nodeHealthSchema.safeParse(payload);
    return parsed.success ? { device: { type, payload: parsed.data, receivedAt } } : null;
  }
  return null;
}

/** Why the stream asks for a reconciliation, as the trigger recorded for the run. */
export function triggerFor(reason: ReconciliationReason): ReconciliationTrigger {
  // Another stream instance answered: the sidecar restarted (or was replaced) since the stored position.
  return reason === 'foreign-stream' ? 'sidecar_restart' : 'missed_sequence';
}
