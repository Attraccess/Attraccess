import {
  commandOutcomePayloadSchema,
  deviceEventPayloadSchema,
  deviceStatePayloadSchema,
  nodeHealthSchema,
  type CommandOutcomePayload,
  type DeviceEventPayload,
  type DeviceStatePayload,
} from '@attraccess/matter-contract';
import type { PluginContext } from '@attraccess/plugins-backend-sdk';
import { Inject, Injectable, type OnModuleDestroy, type OnModuleInit } from '@nestjs/common';
import type { StreamEvent } from '../client/event-stream';
import { MatterCommandService } from '../commands/command.service';
import { MatterConnectionService } from '../connection/connection.service';
import { PLUGIN_CONTEXT } from '../plugin-context';
import { matterStorage, STREAM_POSITION_ROW_ID } from '../plugin-storage/access';
import { MatterStorageService } from '../storage/service';
import { MatterBatteryNotifier } from '../battery/notifier.service';
import { MatterChangeBus } from './change-bus';
import { isCommissionedFabrics, MatterDeviceEventService, type DeviceStreamEvent } from './device-events.service';
import { MatterObservedValues } from './observed.service';
import { MatterRecoveryService } from './recovery.service';

/** `reachable` of Basic Information and Bridged Device Basic Information: the device views show it. */
const REACHABLE_ATTRIBUTE = { clusters: [0x0028, 0x0039], attribute: 0x0011 };

/** Events waiting to be applied. Beyond this, new events are dropped, so memory stays bounded. */
export const MAX_PENDING_EVENTS = 10_000;

type Item =
  | { kind: 'history'; event: DeviceStreamEvent }
  | { kind: 'state'; payload: DeviceStatePayload; receivedAt: string }
  | { kind: 'outcome'; payload: CommandOutcomePayload }
  | { kind: 'inventory' }
  | { kind: 'skip' };
type Pending = { item: Item; cursor: string };

/**
 * Connects the sidecar's event stream to the history, the commands and the live-update signals. Events are applied in
 * order; the stream position is stored after them, so a restarted plugin resumes there. A stream that cannot resume
 * only means: refresh what is shown and read the missed events for the history.
 */
@Injectable()
export class MatterIngestionService implements OnModuleInit, OnModuleDestroy {
  private readonly unsubscribe: (() => void)[] = [];
  private readonly pending: Pending[] = [];
  private draining: Promise<void> | undefined;
  private missed: DeviceEventPayload[] = [];
  private warnedFull = false;
  private dropped = false;
  /** A value or a health report was dropped: unlike an event, only a new snapshot brings it back. */
  private lostReports = false;

  constructor(
    @Inject(PLUGIN_CONTEXT) private readonly context: PluginContext,
    @Inject(MatterConnectionService) private readonly connectionService: MatterConnectionService,
    @Inject(MatterStorageService) private readonly storage: MatterStorageService,
    @Inject(MatterDeviceEventService) private readonly events: MatterDeviceEventService,
    @Inject(MatterRecoveryService) private readonly recovery: MatterRecoveryService,
    @Inject(MatterCommandService) private readonly commands: MatterCommandService,
    @Inject(MatterObservedValues) private readonly observed: MatterObservedValues,
    @Inject(MatterChangeBus) private readonly bus: MatterChangeBus,
    @Inject(MatterBatteryNotifier) private readonly battery: Pick<MatterBatteryNotifier, 'evaluate'>,
  ) {}

  onModuleInit(): void {
    const connection = this.connectionService.connection;
    this.unsubscribe.push(
      connection.onStateChange((status) => {
        // The page then shows the state (and no stale data) at once.
        this.bus.inventoryChanged();
        if (status.state !== 'connected') return;
        const cursor = connection.streamCursor();
        if (cursor !== null && this.pending.length === 0 && !this.draining) void this.storeCursor(cursor);
      }),
      // Matter runs again: read what was missed while it paused.
      this.storage.onStatusChange((status) => {
        this.bus.inventoryChanged();
        if (status.state === 'attached') void this.recovery.recover();
      }),
      connection.onReconciliationRequired(() => {
        this.bus.inventoryChanged();
        // Recorded before the new stream's head is stored: every node's events since its last one may be missing.
        void this.events
          .markUnobserved()
          .catch(() => this.context.logger.warn?.('Matter nodes could not be marked for event recovery.'))
          .then(() => this.recovery.recover());
      }),
      this.events.onRecoveryNeeded((nodes) => void this.recovery.recover(nodes)),
      // A LockOperation event that says who operated the lock gives its last change too.
      this.events.onLockChange((at, source, observedAt, receivedAt) =>
        this.observed.noteLockChange(at, source, observedAt, 'event', receivedAt),
      ),
      connection.onEvent((event) => this.enqueue(event)),
    );
  }

  onModuleDestroy(): void {
    for (const stop of this.unsubscribe.splice(0)) stop();
  }

  /** Resolves when every event received so far has been applied. */
  async idle(): Promise<void> {
    while (this.draining) await this.draining;
  }

  private enqueue({ event, cursor }: StreamEvent): void {
    const item = parseEvent(event.type, event.payload, new Date().toISOString());
    if (this.pending.length >= MAX_PENDING_EVENTS) {
      this.dropped = true;
      if (item.kind === 'history' && item.event.type === 'device.event') this.missed.push(item.event.payload);
      else this.lostReports = true;
      if (!this.warnedFull) {
        this.warnedFull = true;
        this.context.logger.warn?.('Matter events arrive faster than they can be stored; some were dropped.');
      }
      return;
    }
    this.pending.push({ item, cursor });
    this.draining ??= this.drain();
  }

  private async drain(): Promise<void> {
    try {
      while (this.pending.length > 0) {
        const { item, cursor } = this.pending.shift() as Pending;
        await this.apply(item).catch(() => this.context.logger.warn?.('A Matter event could not be applied.'));
        await this.recoverMissed();
        // Only the events the history needs move the stored position: a replay of the others changes nothing.
        if (item.kind === 'history' || this.pending.length === 0) await this.storeCursor(cursor);
      }
    } finally {
      // In the same tick as the empty-queue check, so an event enqueued right after it starts a new drain.
      this.draining = undefined;
      this.warnedFull = false;
    }
  }

  private async apply(item: Item): Promise<void> {
    if (item.kind === 'inventory') return this.bus.inventoryChanged();
    if (item.kind === 'outcome') return this.commands.sidecarOutcome(item.payload);
    if (item.kind === 'history') {
      if (item.event.type === 'device.event') this.observed.noteLockEvent(item.event.payload);
      const failed = await this.events.ingest([item.event]);
      for (const entry of failed) {
        this.dropped = true;
        if (entry.type === 'device.event') this.missed.push(entry.payload);
      }
      return;
    }
    if (item.kind !== 'state') return;
    try {
      await this.applyState(item.payload, item.receivedAt);
    } finally {
      // After the values derived from it are known, and even when recording it failed.
      this.bus.stateReport(item.payload);
    }
  }

  private async applyState(payload: DeviceStatePayload, receivedAt: string): Promise<void> {
    this.bus.stateChanged(payload.nodeId, payload.endpointId, payload.clusterId);
    // A bridged device that comes or goes changes the device itself, not only its values.
    if (
      REACHABLE_ATTRIBUTE.clusters.includes(payload.clusterId) &&
      payload.attributeId === REACHABLE_ATTRIBUTE.attribute
    ) {
      this.bus.inventoryChanged();
    }
    // A subscription's first report is not a change anyone watched: it neither confirms nor records anything.
    if (!payload.priming && !payload.fault) await this.commands.report(payload, receivedAt);
    const change = this.observed.observe(payload);
    // Judged apart from the stream: it reads the device, and a slow read must not hold back other events.
    void this.battery.evaluate(payload);
    if (!change) return;
    const source = await this.events.recordExternalLockChange(payload, change.previous);
    if (source) this.observed.noteLockChange(payload, source, payload.observedAt, 'report');
  }

  /** The cursor moved past events that were not applied: their nodes' events are read again. */
  private async recoverMissed(): Promise<void> {
    if (!this.dropped) return;
    this.dropped = false;
    const events = this.missed.splice(0);
    try {
      if (events.length > 0) await this.events.markMissed(events);
    } catch {
      this.context.logger.warn?.('Matter nodes could not be marked for event recovery.');
    }
    if (this.lostReports) this.bus.reportsWereLost();
    this.lostReports = false;
    void this.recovery.recover();
  }

  private async storeCursor(cursor: string): Promise<void> {
    try {
      await matterStorage(this.context).tables.streamPosition.upsert(
        { id: STREAM_POSITION_ROW_ID, cursor, updatedAt: new Date().toISOString() },
        { conflictOn: ['id'] },
      );
    } catch {
      this.context.logger.debug?.('The Matter event stream position could not be stored.');
    }
  }
}

function parseEvent(type: string, payload: unknown, receivedAt: string): Item {
  const history = (event: DeviceStreamEvent): Item => ({ kind: 'history', event });
  if (type === 'fabric.changed' || type === 'commissioning.progress') return { kind: 'inventory' };
  if (type === 'device.state') {
    const parsed = deviceStatePayloadSchema.safeParse(payload);
    if (!parsed.success) return { kind: 'skip' };
    // The fabric count is also history: other administrators.
    return isCommissionedFabrics(parsed.data)
      ? history({ type, payload: parsed.data, receivedAt })
      : { kind: 'state', payload: parsed.data, receivedAt };
  }
  if (type === 'command.outcome') {
    const parsed = commandOutcomePayloadSchema.safeParse(payload);
    return parsed.success ? { kind: 'outcome', payload: parsed.data } : { kind: 'skip' };
  }
  if (type === 'device.event') {
    const parsed = deviceEventPayloadSchema.safeParse(payload);
    return parsed.success ? history({ type, payload: parsed.data, receivedAt }) : { kind: 'skip' };
  }
  if (type === 'subscription.report') {
    const parsed = nodeHealthSchema.safeParse(payload);
    return parsed.success ? history({ type, payload: parsed.data, receivedAt }) : { kind: 'skip' };
  }
  return { kind: 'skip' };
}
