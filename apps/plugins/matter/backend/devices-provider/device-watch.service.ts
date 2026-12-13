// The devices somebody looks at. Everything the event stream says about them is applied here in order to an in-memory
// model per device, and told step by step. Nothing is stored, and a device is asked for a snapshot only when it is first
// watched or the stream lost its place, never per report.
import type { DeviceStatePayload, NodeHealth, NodeStateSnapshot } from '@attraccess/matter-contract';
import type { PluginContext } from '@attraccess/plugins-backend-sdk';
import { Inject, Injectable, type OnModuleDestroy, type OnModuleInit } from '@nestjs/common';
import { MatterChangeBus, type MatterDeviceEvent } from '../devices/change-bus';
import { MatterDeviceReadService, type LiveNode } from '../devices/live.service';
import { MatterObservedValues, type ActivityChange } from '../devices/observed.service';
import { MatterEndpointStateService } from '../devices/state.service';
import { PLUGIN_CONTEXT } from '../plugin-context';
import { attributeKey, DeviceModel, type Arrival } from './device-model';
import { hasLeft } from './node-facts';
import { MatterReadinessService, type Interruption } from './readiness.service';

/** Items held while a device's snapshot is read. */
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
  | { kind: 'health' }
  | { kind: 'event'; event: MatterDeviceEvent }
  | { kind: 'structure' };

export interface DeviceWatcher {
  updated(model: DeviceModel, update: DeviceUpdate): void;
  /** There is no such device (any more). */
  gone(): void;
  /** The device is not heard until the next `loaded`. */
  interrupted(reason: Interruption): void;
}

type StreamItem =
  | { kind: 'report'; nodeId: string; payload: DeviceStatePayload }
  | { kind: 'health'; nodeId: string; report: NodeHealth }
  | { kind: 'activity'; nodeId: string; change: ActivityChange }
  | { kind: 'event'; nodeId: string; event: MatterDeviceEvent };

type Watched = {
  nodeId: string;
  watcher: DeviceWatcher;
  model: DeviceModel | null;
  /** Reading the snapshot: stream items wait. */
  loading: boolean;
  /** The stream was followed since the last snapshot. Until then stream items wait as well. */
  heard: boolean;
  /** Read it once more: something got lost, or nobody could say. */
  again: boolean;
  waiting: StreamItem[];
  /** The attributes it had when last looked at, to notice a part a bridge dropped or added; null: not looked at yet. */
  shape: string | null;
  lookedAt: number;
};

const shapeOf = ({ attributes }: NodeStateSnapshot): string => attributes.map(attributeKey).sort().join();

const isBridge = (model: DeviceModel): boolean =>
  model.node.endpoints.some(
    ({ bridged, deviceTypes }) =>
      bridged !== null || deviceTypes.some(({ deviceTypeId }) => deviceTypeId === AGGREGATOR),
  );

@Injectable()
export class MatterDeviceWatchService implements OnModuleInit, OnModuleDestroy {
  private readonly devices = new Set<Watched>();
  private readonly stops: (() => void)[] = [];
  private steps: (() => void)[] = [];
  private stepping = false;
  private structureTimer: NodeJS.Timeout | undefined;
  private structureDirty = false;
  /** Counts the interruptions: what was asked for before one says nothing about what happened since. */
  private epoch = 0;

  constructor(
    @Inject(PLUGIN_CONTEXT) private readonly context: PluginContext,
    @Inject(MatterReadinessService) private readonly readiness: MatterReadinessService,
    @Inject(MatterDeviceReadService) private readonly reads: Pick<MatterDeviceReadService, 'node' | 'liveNodes'>,
    @Inject(MatterEndpointStateService) private readonly states: Pick<MatterEndpointStateService, 'snapshot' | 'view'>,
    @Inject(MatterObservedValues) private readonly observed: Pick<MatterObservedValues, 'onActivity' | 'activity'>,
    @Inject(MatterChangeBus) private readonly bus: MatterChangeBus,
  ) {}

  onModuleInit(): void {
    const subscriptions = [
      this.bus.stateReports.subscribe((payload) => this.stream({ kind: 'report', nodeId: payload.nodeId, payload })),
      this.bus.healthReports.subscribe((report) => this.stream({ kind: 'health', nodeId: report.nodeId, report })),
      this.bus.deviceEvents.subscribe((event) => this.stream({ kind: 'event', nodeId: event.event.nodeId, event })),
      this.bus.reportsLost.subscribe(() => this.interrupt('reports_lost')),
      this.bus.changes.subscribe((change) => {
        if (change.kind === 'inventory') this.scheduleStructure();
      }),
    ];
    const retry = setInterval(() => this.retry(), RETRY_MS);
    retry.unref();
    this.stops.push(
      ...subscriptions.map((subscription) => () => subscription.unsubscribe()),
      this.observed.onActivity((change) => this.stream({ kind: 'activity', nodeId: change.nodeId, change })),
      this.readiness.onInterruption((reason) => this.interrupt(reason)),
      // Nothing says when the stream has caught up, so everything is read again.
      this.readiness.onReady(() => this.step(() => this.loadAll())),
      () => clearInterval(retry),
    );
  }

  onModuleDestroy(): void {
    for (const stop of this.stops.splice(0)) stop();
    clearTimeout(this.structureTimer);
    this.steps = [];
    this.devices.clear();
  }

  /** Follows a device until the returned release is called. */
  watch(nodeId: string, watcher: DeviceWatcher): () => void {
    const watched: Watched = {
      nodeId,
      watcher,
      model: null,
      loading: false,
      heard: false,
      again: false,
      waiting: [],
      shape: null,
      lookedAt: 0,
    };
    this.devices.add(watched);
    this.step(() => {
      const { interruption } = this.readiness;
      if (interruption) this.tell(watched, () => watcher.interrupted(interruption));
      else this.load(watched);
    });
    return () => this.devices.delete(watched);
  }

  // --- in order ----------------------------------------------------------------------------------

  /** Runs a step at once, or after the one that led to it. */
  private step(work: () => void): void {
    this.steps.push(work);
    if (this.stepping) return;
    this.stepping = true;
    try {
      for (let next = this.steps.shift(); next; next = this.steps.shift()) next();
    } finally {
      this.stepping = false;
    }
  }

  private tell(watched: Watched, say: () => void): void {
    if (!this.devices.has(watched)) return;
    try {
      say();
    } catch (error) {
      this.context.logger.warn?.(
        `An update of the Matter device ${watched.nodeId} could not be told: ${String(error)}`,
      );
    }
  }

  private update(watched: Watched, model: DeviceModel, update: DeviceUpdate): void {
    this.tell(watched, () => watched.watcher.updated(model, update));
  }

  private interrupt(reason: Interruption): void {
    this.step(() => {
      this.epoch += 1;
      for (const watched of [...this.devices]) {
        watched.heard = false;
        this.tell(watched, () => watched.watcher.interrupted(reason));
      }
      // Reports got lost while Matter runs: what it holds can be read right away.
      if (this.readiness.interruption === null) this.loadAll();
    });
  }

  private stream(item: StreamItem): void {
    this.step(() => {
      for (const watched of [...this.devices]) {
        if (watched.nodeId !== item.nodeId) continue;
        if (watched.model && watched.heard && !watched.loading) this.apply(watched, watched.model, item);
        // A value can be read again, an event cannot: those stay.
        else if (item.kind === 'event' || watched.waiting.length < MAX_WAITING_ITEMS) watched.waiting.push(item);
        else watched.again = true;
      }
    });
  }

  private apply(watched: Watched, model: DeviceModel, item: StreamItem): void {
    if (item.kind === 'event') return this.update(watched, model, { kind: 'event', event: item.event });
    if (item.kind === 'health') {
      if (model.applyHealth(item.report)) this.update(watched, model, { kind: 'health' });
      return;
    }
    if (item.kind === 'activity') {
      const { endpointId, after, at, live } = item.change;
      model.setActivity(endpointId, after);
      const seen = at === null || Date.parse(at) >= Date.parse(model.watchedSince);
      return this.update(watched, model, { kind: 'activity', endpointId, live: live && seen });
    }
    const { payload } = item;
    if (!model.apply(payload)) return;
    const { endpointId, clusterId, attributeId } = payload;
    const arrival = { endpointId, clusterId, attributeId };
    this.update(watched, model, { kind: 'report', endpointId, arrival, live: payload.priming !== true });
  }

  // --- loading -----------------------------------------------------------------------------------

  private loadAll(): void {
    for (const watched of [...this.devices]) this.load(watched);
  }

  private load(watched: Watched): void {
    if (watched.loading) {
      watched.again = true;
      return;
    }
    watched.loading = true;
    watched.again = false;
    const { epoch } = this;
    const look = async () => {
      const live = await this.reads.node(watched.nodeId);
      return { live, snapshot: await this.states.snapshot(live) };
    };
    look().then(
      (found) => this.step(() => this.loaded(watched, found, epoch)),
      (error) => this.step(() => (hasLeft(error) ? this.depart(watched) : this.failed(watched, epoch))),
    );
  }

  /** Nobody could say: the known values stand, and the retry asks again. */
  private failed(watched: Watched, epoch: number): void {
    watched.loading = false;
    if (!this.devices.has(watched)) return;
    if (watched.heard) this.release(watched);
    watched.again = true;
    // Asked too early, such as before Matter ran again: no need to wait for the retry.
    if (epoch !== this.epoch && this.readiness.interruption === null) this.load(watched);
  }

  private loaded(
    watched: Watched,
    { live, snapshot }: { live: LiveNode; snapshot: NodeStateSnapshot },
    epoch: number,
  ): void {
    if (!this.devices.has(watched)) return;
    if (epoch !== this.epoch) return this.failed(watched, epoch);
    watched.loading = false;
    watched.heard = true;
    watched.shape = null;
    // Only a report newer than the snapshot: an older one would bring back a value that has changed since.
    const pending = new Set(
      watched.waiting.flatMap((item) =>
        item.kind === 'report' && Date.parse(item.payload.observedAt) >= Date.parse(snapshot.takenAt)
          ? [attributeKey(item.payload)]
          : [],
      ),
    );
    const model = watched.model ?? new DeviceModel(this.states, live, snapshot, snapshot.takenAt);
    if (watched.model) model.replace(live, snapshot, pending);
    watched.model = model;
    for (const { endpointId } of live.node.endpoints) {
      // What was observed before the first change that still waits to be told.
      const next = watched.waiting.find((item) => item.kind === 'activity' && item.change.endpointId === endpointId);
      const known = this.observed.activity(live.fabricId, watched.nodeId, endpointId);
      model.setActivity(endpointId, next?.kind === 'activity' ? next.change.before : known);
    }
    this.update(watched, model, { kind: 'loaded' });
    this.release(watched);
    if (watched.again) this.load(watched);
    else this.update(watched, model, { kind: 'verified' });
  }

  /** Applies what arrived while the snapshot was read. */
  private release(watched: Watched): void {
    const { model } = watched;
    if (!model) return;
    for (const item of watched.waiting.splice(0)) this.apply(watched, model, item);
  }

  private depart(watched: Watched): void {
    watched.loading = false;
    watched.heard = false;
    watched.again = false;
    watched.waiting = [];
    // One that comes back starts over.
    watched.model = null;
    this.tell(watched, () => watched.watcher.gone());
  }

  private retry(): void {
    if (this.readiness.interruption) return;
    for (const watched of [...this.devices]) {
      if (watched.again && !watched.loading) this.load(watched);
      else void this.lookAtParts(watched);
    }
    if (this.structureDirty) this.scheduleStructure();
  }

  /**
   * A bridge drops and adds parts without the sidecar announcing it. Only the bridge's values are asked for, which the
   * sidecar has at hand; the device list would have it ask every device who administers it.
   */
  private async lookAtParts(watched: Watched): Promise<void> {
    if (watched.loading || !watched.model || !isBridge(watched.model)) return;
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
    if (this.devices.size === 0 || this.structureTimer) return;
    this.structureTimer = setTimeout(() => {
      this.structureTimer = undefined;
      this.structureDirty = false;
      this.reads.liveNodes().then(
        (nodes) => this.step(() => this.restructure(new Map(nodes.map((live) => [live.node.nodeId, live])))),
        () => {
          this.structureDirty = true;
        },
      );
    }, STRUCTURE_DELAY_MS);
    this.structureTimer.unref();
  }

  private restructure(nodes: Map<string, LiveNode>): void {
    if (this.readiness.interruption) return;
    for (const watched of [...this.devices]) {
      const { model } = watched;
      const live = nodes.get(watched.nodeId);
      if (live && model) {
        model.restructure(live);
        if (watched.heard) this.update(watched, model, { kind: 'structure' });
      } else if (live || model) {
        // It is there (again), or missing from the list: asked for by itself, a device that left says so for sure.
        this.load(watched);
      }
    }
  }
}
