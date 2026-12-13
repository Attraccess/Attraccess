// The devices that flows watch. Everything the event stream says about them is applied here in order, one item at a time,
// to an in-memory model per device; trigger nodes and waits judge each step. Nothing is stored, and a device is asked
// for a snapshot only when it is first watched or the stream lost its place, never per report.
import type { DeviceStatePayload, NodeHealth, NodeStateSnapshot } from '@attraccess/matter-contract';
import type { PluginContext } from '@attraccess/plugins-backend-sdk';
import { Inject, Injectable, type OnModuleDestroy, type OnModuleInit } from '@nestjs/common';
import { MatterConnectionService } from '../connection/connection.service';
import { MatterChangeBus, type MatterDeviceEvent } from '../devices/change-bus';
import { MatterDeviceReadService, type LiveNode } from '../devices/live.service';
import { MatterObservedValues, type ActivityChange } from '../devices/observed.service';
import { MatterEndpointStateService } from '../devices/state.service';
import { PLUGIN_CONTEXT } from '../plugin-context';
import { MatterStorageService } from '../storage/service';
import { hasLeft } from './common-fields';
import { attributeKey, DeviceModel, type Arrival } from './device-model';

/** Items held while a device's first snapshot is read, or while the trigger nodes are looked up. */
export const MAX_WAITING_ITEMS = 5_000;
const RETRY_MS = 5_000;
/** Structure changes come in bursts (a commissioning reports its progress). */
const STRUCTURE_DELAY_MS = 300;
/** How often the parts of a bridge are listed whose values do not all fit in a snapshot, so a change may not show. */
const TRUNCATED_LOOK_MS = 60_000;
/** The device type of a bridge's part that holds its bridged devices. */
const AGGREGATOR = 0x000e;

/** What a watcher is told after the model changed. `live`: the change was seen happening. */
export type DeviceUpdate =
  /** The device was read as a whole. Reports that arrived meanwhile follow, then `verified`. */
  | { kind: 'loaded' }
  /** Every value is what the sidecar holds since the last (re)connect. */
  | { kind: 'verified' }
  | { kind: 'report'; endpointId: number; arrival: Arrival; live: boolean }
  | { kind: 'activity'; endpointId: number; live: boolean }
  | { kind: 'health'; report: NodeHealth }
  | { kind: 'event'; event: MatterDeviceEvent }
  | { kind: 'structure' };
export type UpdateListener = (model: DeviceModel, update: DeviceUpdate) => void;

type StreamItem =
  | { kind: 'report'; nodeId: string; payload: DeviceStatePayload }
  | { kind: 'health'; nodeId: string; report: NodeHealth }
  | { kind: 'activity'; nodeId: string; change: ActivityChange }
  | { kind: 'event'; nodeId: string; event: MatterDeviceEvent };
type Item =
  | StreamItem
  | { kind: 'loaded'; nodeId: string; watched: Watched; live: LiveNode; snapshot: NodeStateSnapshot; epoch: number }
  | { kind: 'verified'; watched: Watched; epoch: number }
  | { kind: 'gone'; nodeId: string; watched: Watched }
  | { kind: 'reload' }
  | { kind: 'connection' }
  | { kind: 'structure'; nodes: Map<string, LiveNode> };

type Watched = {
  nodeId: string;
  users: number;
  model: DeviceModel | null;
  /** Reading the snapshot: stream items wait. */
  loading: boolean;
  /** The stream lost its place while the snapshot was read: read it once more. */
  again: boolean;
  waiting: StreamItem[];
  watchedSince: string | null;
  /** The connection its values were last read over; older ones say nothing about what happened since. */
  verified: number | null;
  /** The attributes it had when last looked at, to notice a part a bridge dropped or added; null: not looked at yet. */
  shape: string | null;
  lookedAt: number;
};

const shapeOf = ({ attributes }: NodeStateSnapshot): string => attributes.map(attributeKey).sort().join();

const isStreamItem = (item: Item): item is StreamItem =>
  item.kind === 'report' || item.kind === 'health' || item.kind === 'activity' || item.kind === 'event';

/** What a later snapshot makes up for. */
const isReport = (item: Item): boolean => isStreamItem(item) && item.kind !== 'event';

const isBridge = (model: DeviceModel | null): boolean =>
  model?.node.endpoints.some(
    ({ bridged, deviceTypes }) =>
      bridged !== null || deviceTypes.some(({ deviceTypeId }) => deviceTypeId === AGGREGATOR),
  ) ?? false;

@Injectable()
export class MatterDeviceWatchService implements OnModuleInit, OnModuleDestroy {
  private readonly devices = new Map<string, Watched>();
  private readonly listeners = new Set<UpdateListener>();
  private readonly stops: (() => void)[] = [];
  private queue: Item[] = [];
  private draining = false;
  private closed = false;
  private structureTimer: NodeJS.Timeout | undefined;
  private structureDirty = false;
  /** Counts the times Matter started to run again, and those the stream lost its place. */
  private epoch = 0;
  /** Called before a stream item is applied; the trigger nodes are then known as they are saved now. */
  private gate: (() => Promise<void> | undefined) | undefined;

  constructor(
    @Inject(PLUGIN_CONTEXT) private readonly context: PluginContext,
    @Inject(MatterConnectionService) private readonly connectionService: Pick<MatterConnectionService, 'connection'>,
    @Inject(MatterDeviceReadService) private readonly reads: Pick<MatterDeviceReadService, 'node' | 'liveNodes'>,
    @Inject(MatterEndpointStateService) private readonly states: Pick<MatterEndpointStateService, 'snapshot' | 'view'>,
    @Inject(MatterObservedValues) private readonly observed: Pick<MatterObservedValues, 'onActivity' | 'activity'>,
    @Inject(MatterChangeBus) private readonly bus: MatterChangeBus,
    @Inject(MatterStorageService) private readonly storage: Pick<MatterStorageService, 'status' | 'onStatusChange'>,
  ) {}

  onModuleInit(): void {
    const { connection } = this.connectionService;
    const subscriptions = [
      this.bus.stateReports.subscribe((payload) => this.push({ kind: 'report', nodeId: payload.nodeId, payload })),
      this.bus.healthReports.subscribe((report) => this.push({ kind: 'health', nodeId: report.nodeId, report })),
      this.bus.deviceEvents.subscribe((event) => this.push({ kind: 'event', nodeId: event.event.nodeId, event })),
      this.bus.reportsLost.subscribe(() => this.reload()),
      this.bus.changes.subscribe((change) => {
        if (change.kind === 'inventory') this.scheduleStructure();
      }),
    ];
    const retry = setInterval(() => this.retry(), RETRY_MS);
    retry.unref();
    this.stops.push(
      ...subscriptions.map((subscription) => () => subscription.unsubscribe()),
      this.observed.onActivity((change) => this.push({ kind: 'activity', nodeId: change.nodeId, change })),
      connection.onReconciliationRequired(() => this.reload()),
      // Matter only runs, and answers, while the storage is attached, which follows each connection. Nothing says when the
      // stream has caught up after that, so everything is read again.
      this.storage.onStatusChange(({ state }) => {
        if (state === 'attached') this.reload();
      }),
      () => clearInterval(retry),
    );
  }

  onModuleDestroy(): void {
    this.closed = true;
    for (const stop of this.stops.splice(0)) stop();
    clearTimeout(this.structureTimer);
    this.queue = [];
    this.devices.clear();
    this.listeners.clear();
  }

  get connected(): boolean {
    return this.connectionService.connection.status().state === 'connected';
  }

  /** Whether the model holds what the sidecar holds now, rather than what was known before an outage. */
  isVerified(nodeId: string): boolean {
    const running = this.connected && this.storage.status().state === 'attached';
    return running && this.devices.get(nodeId)?.verified === this.epoch;
  }

  onUpdate(listener: UpdateListener): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  /** Runs `gate` before each stream item is applied, and waits for what it returns. */
  setGate(gate: () => Promise<void> | undefined): void {
    this.gate = gate;
  }

  /** Keeps a device's model until the returned release is called. */
  watch(nodeId: string): () => void {
    let watched = this.devices.get(nodeId);
    if (!watched) {
      watched = {
        nodeId,
        users: 0,
        model: null,
        loading: false,
        again: false,
        waiting: [],
        watchedSince: null,
        verified: null,
        shape: null,
        lookedAt: 0,
      };
      this.devices.set(nodeId, watched);
      this.load(watched);
    }
    watched.users += 1;
    const held = watched;
    let released = false;
    return () => {
      if (released) return;
      released = true;
      held.users -= 1;
      if (held.users === 0 && this.devices.get(nodeId) === held) this.devices.delete(nodeId);
    };
  }

  /** The device as far as the stream was applied; null while nothing is known about it. */
  model(nodeId: string): DeviceModel | null {
    return this.devices.get(nodeId)?.model ?? null;
  }

  // --- the queue ---------------------------------------------------------------------------------

  private reload(): void {
    this.epoch += 1;
    this.push({ kind: 'reload' });
  }

  private push(item: Item): void {
    if (this.closed) return;
    if (isReport(item) && this.queue.length >= MAX_WAITING_ITEMS) {
      this.context.logger.warn?.('Matter reports arrive faster than flows can judge them; the values are read again.');
      // A value can be read again, an event cannot: those stay.
      this.queue = this.queue.filter((waiting) => !isReport(waiting));
      this.reload();
      return;
    }
    this.queue.push(item);
    if (!this.draining) void this.drain();
  }

  /** Applies the waiting items in order. Without anything to wait for this happens at once, in the same tick. */
  private async drain(): Promise<void> {
    this.draining = true;
    try {
      while (this.queue.length > 0) {
        const ready = isStreamItem(this.queue[0]) ? this.gate?.() : undefined;
        if (ready) await ready.catch(() => undefined);
        // The plugin may have stopped, or the queue been cut, meanwhile.
        const item = this.queue.shift();
        if (!item) continue;
        try {
          this.apply(item);
        } catch (error) {
          this.context.logger.warn?.(`A Matter ${item.kind} could not be judged for flows: ${String(error)}`);
        }
      }
    } finally {
      this.draining = false;
    }
  }

  private apply(item: Item): void {
    if (isStreamItem(item)) {
      const watched = this.devices.get(item.nodeId);
      if (!watched) return;
      if (watched.model && !watched.loading) return this.applyStream(watched.model, item);
      if (item.kind === 'event' || watched.waiting.length < MAX_WAITING_ITEMS) watched.waiting.push(item);
      else watched.again = true;
      return;
    }
    if (item.kind === 'loaded') return this.finishLoad(item);
    if (item.kind === 'gone') return this.depart(item.watched);
    if (item.kind === 'structure') return this.restructure(item.nodes);
    if (item.kind === 'verified') return this.verify(item.watched, item.epoch);
    for (const watched of this.devices.values()) this.load(watched);
  }

  private notify(model: DeviceModel, update: DeviceUpdate): void {
    for (const listener of [...this.listeners]) {
      try {
        listener(model, update);
      } catch (error) {
        this.context.logger.warn?.(`A flow could not judge a Matter update: ${String(error)}`);
      }
    }
  }

  private applyStream(model: DeviceModel, item: StreamItem): void {
    if (item.kind === 'event') return this.notify(model, { kind: 'event', event: item.event });
    if (item.kind === 'health') {
      if (model.applyHealth(item.report)) this.notify(model, { kind: 'health', report: item.report });
      return;
    }
    if (item.kind === 'activity') {
      const { endpointId, after, at, live } = item.change;
      model.setActivity(endpointId, after);
      const watched = at === null || Date.parse(at) >= Date.parse(model.watchedSince);
      return this.notify(model, { kind: 'activity', endpointId, live: live && watched });
    }
    const { payload } = item;
    if (!model.apply(payload)) return;
    const { endpointId, clusterId, attributeId, source } = payload;
    const arrival = { endpointId, clusterId, attributeId, source };
    this.notify(model, { kind: 'report', endpointId, arrival, live: payload.priming !== true });
  }

  // --- loading -----------------------------------------------------------------------------------

  private load(watched: Watched): void {
    if (watched.loading) {
      watched.again = true;
      return;
    }
    watched.loading = true;
    const { epoch } = this;
    void (async () => {
      try {
        const live = await this.reads.node(watched.nodeId);
        const snapshot = await this.states.snapshot(live);
        this.push({ kind: 'loaded', nodeId: watched.nodeId, watched, live, snapshot, epoch });
      } catch (error) {
        if (hasLeft(error)) this.push({ kind: 'gone', nodeId: watched.nodeId, watched });
        else {
          watched.loading = false;
          // Nobody could say: the known values stand, and the retry asks again.
          if (watched.model) this.release(watched);
          watched.again = true;
          // Asked too early, such as before Matter ran again: no need to wait for the retry.
          if (epoch !== this.epoch && this.devices.get(watched.nodeId) === watched) {
            watched.again = false;
            this.load(watched);
          }
        }
      }
    })();
  }

  private finishLoad({ watched, live, snapshot, epoch }: Extract<Item, { kind: 'loaded' }>): void {
    if (this.devices.get(watched.nodeId) !== watched) return;
    watched.loading = false;
    watched.shape = null;
    watched.watchedSince ??= snapshot.takenAt;
    const later = [...watched.waiting, ...this.queue.filter((item) => isStreamItem(item))].filter(
      (item): item is StreamItem => isStreamItem(item) && item.nodeId === watched.nodeId,
    );
    // Only a report newer than the snapshot: an older one would bring back a value that has changed since.
    const pending = new Set(
      later.flatMap((item) =>
        item.kind === 'report' && Date.parse(item.payload.observedAt) >= Date.parse(snapshot.takenAt)
          ? [attributeKey(item.payload)]
          : [],
      ),
    );
    // A device that was absent before starts over.
    if (watched.model?.watchedSince) watched.model.replace(live, snapshot, pending);
    else watched.model = new DeviceModel(this.states, live, snapshot, watched.watchedSince);
    for (const { endpointId } of live.node.endpoints) {
      // What was observed before the first change that still waits to be judged.
      const next = later.find((item) => item.kind === 'activity' && item.change.endpointId === endpointId);
      const activity =
        next?.kind === 'activity'
          ? next.change.before
          : this.observed.activity(live.fabricId, watched.nodeId, endpointId);
      watched.model.setActivity(endpointId, activity);
    }
    this.notify(watched.model, { kind: 'loaded' });
    this.release(watched);
    if (watched.again) {
      watched.again = false;
      this.load(watched);
      return;
    }
    // Behind the reports that still wait in the queue: only they make the values complete.
    this.push({ kind: 'verified', watched, epoch });
  }

  private verify(watched: Watched, epoch: number): void {
    if (this.devices.get(watched.nodeId) !== watched || !watched.model) return;
    watched.verified = epoch;
    if (this.isVerified(watched.nodeId)) this.notify(watched.model, { kind: 'verified' });
  }

  /** Applies what arrived while the snapshot was read. */
  private release(watched: Watched): void {
    const { model } = watched;
    if (!model) return;
    for (const item of watched.waiting.splice(0)) this.applyStream(model, item);
  }

  private depart(watched: Watched): void {
    watched.loading = false;
    watched.waiting = [];
    if (this.devices.get(watched.nodeId) !== watched) return;
    if (watched.model) watched.model.gone = true;
    else watched.model = this.absent(watched.nodeId);
    this.notify(watched.model, { kind: 'structure' });
  }

  /** A device that was not in the fabric when it was first asked for. */
  private absent(nodeId: string): DeviceModel {
    const node = { nodeId, nodeLabel: null, productName: null, endpoints: [] } as unknown as LiveNode['node'];
    const snapshot = { attributes: [], health: { lastReportAt: null } } as unknown as NodeStateSnapshot;
    const model = new DeviceModel(this.states, { fabricId: '', node, health: undefined }, snapshot, '');
    model.gone = true;
    return model;
  }

  private retry(): void {
    if (!this.connected) return;
    for (const watched of this.devices.values()) {
      if (watched.loading || (watched.model && !watched.again)) continue;
      watched.again = false;
      this.load(watched);
    }
    if (this.structureDirty) this.scheduleStructure();
    for (const watched of this.devices.values()) if (isBridge(watched.model)) void this.lookAtParts(watched);
  }

  /**
   * A bridge drops and adds parts without the sidecar announcing it. Only the bridge's values are asked for, which the
   * sidecar has at hand; the device list would have it ask every device who administers it.
   */
  private async lookAtParts(watched: Watched): Promise<void> {
    if (watched.loading || !watched.model || watched.model.gone) return;
    try {
      const snapshot = await this.states.snapshot(watched.model);
      const shape = shapeOf(snapshot);
      const due = snapshot.truncated && Date.now() - watched.lookedAt >= TRUNCATED_LOOK_MS;
      if (shape === watched.shape && !due) return;
      watched.shape = shape;
      watched.lookedAt = Date.now();
      this.scheduleStructure();
    } catch {
      // Not now: the next retry asks again, and a device that left is announced.
    }
  }

  // --- structure ---------------------------------------------------------------------------------

  /** Devices, parts or names changed: look at all of them once the burst is over. */
  private scheduleStructure(): void {
    if (this.devices.size === 0 || this.structureTimer || this.closed) return;
    this.structureTimer = setTimeout(() => {
      this.structureTimer = undefined;
      this.structureDirty = false;
      this.reads
        .liveNodes()
        .then((nodes) =>
          this.push({ kind: 'structure', nodes: new Map(nodes.map((live) => [live.node.nodeId, live])) }),
        )
        .catch(() => {
          this.structureDirty = true;
        });
    }, STRUCTURE_DELAY_MS);
    this.structureTimer.unref();
  }

  private restructure(nodes: Map<string, LiveNode>): void {
    for (const watched of this.devices.values()) {
      const { model } = watched;
      if (!model) continue;
      const live = nodes.get(watched.nodeId);
      if (live && !model.gone) {
        model.restructure(live);
        this.notify(model, { kind: 'structure' });
      } else if (live || !model.gone) {
        // It came back, or it is missing from the list: asked for by itself, a device that left says so for sure.
        this.load(watched);
      }
    }
  }
}
