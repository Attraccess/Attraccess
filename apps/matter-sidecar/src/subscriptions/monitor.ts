import {
  MAX_EVENT_READ_EVENTS,
  MAX_SNAPSHOT_ATTRIBUTES,
  isProfileAttribute,
  type DeviceEventPayload,
  type DeviceFacts,
  type DeviceStatePayload,
  type EventReadResult,
  type IcdFacts,
  type NodeHealth,
  type NodeStateSnapshot,
} from '@attraccess/matter-contract';
import { ClientNode, type Endpoint, type ServerNode } from '@matter/main';
import {
  ChangeNotificationService,
  ClientNodePhysicalProperties,
  NetworkClient,
  NodeConnectionState,
} from '@matter/main/node';
import { Read } from '@matter/main/protocol';
import { EventNumber } from '@matter/main/types';
import type { Logger } from '../logger';
import { isStepTimeout, nodeIdOf, withTimeout } from '../nodes/peers';
import { deviceFactsOf } from '../inventory/facts';
import { faultOf } from './faults';
import { NodeHealthTracker, type DeviceFault, type HealthFacts } from './health';
import { toEventData, toJsonValue } from './normalize';

export type MonitorPublish = {
  state(payload: DeviceStatePayload): void;
  event(payload: DeviceEventPayload): void;
  health(payload: NodeHealth): void;
};

export type MonitorOptions = {
  /** The fabric of the running controller, or null while there is none. */
  fabricId: () => string | null;
  publish: MonitorPublish;
  logger: Logger;
  now?: () => Date;
  /** Keeps a node's active fault in the storage, so it outlives a restart. */
  persistFault?: (nodeId: string, fault: string | null) => Promise<unknown>;
  /** How often health is derived again without new reports. */
  sweepMs?: number;
};

/** How often silence is judged again. */
const SWEEP_MS = 5_000;

type ClusterLike = {
  id: number;
  attributes?: Record<string, { id: number } | undefined>;
};
type BehaviorLike = { id: string; cluster?: ClusterLike };
type Disposer = () => void;

const BASIC_INFORMATION = 0x0028;
const LEAVE_EVENT = 0x02;
const START_UP_EVENT = 0x00;
/** A device.state maxIntervalSec above this is not sent; the health report still carries it. */
const STATE_MAX_INTERVAL_CAP = 3_600;
const PRIORITIES = ['debug', 'info', 'critical'] as const;

const CONNECTION_STATES: Record<number, NodeHealth['connectionState']> = {
  [NodeConnectionState.Connected]: 'connected',
  [NodeConnectionState.Disconnected]: 'disconnected',
  [NodeConnectionState.Reconnecting]: 'reconnecting',
  [NodeConnectionState.WaitingForDeviceDiscovery]: 'discovering',
};
const REASON_FOR_STATE: Record<NodeHealth['connectionState'], NodeHealth['reason']> = {
  connected: 'connected',
  disconnected: 'disconnected',
  reconnecting: 'reconnecting',
  discovering: 'discovery_pending',
};

const integerOrNull = (value: unknown, max = 0xffff_ffff): number | null => {
  const number = typeof value === 'bigint' ? Number(value) : value;
  return typeof number === 'number' && Number.isFinite(number) && number >= 0 && number <= max
    ? Math.round(number)
    : null;
};

/** The peer (client node) that owns `endpoint`, or undefined for the controller's own endpoints. */
function peerOf(endpoint: Endpoint): ClientNode | undefined {
  for (let current: Endpoint | undefined = endpoint; current !== undefined; current = current.owner) {
    if (current instanceof ClientNode) return current;
  }
  return undefined;
}

/** Events one read collects at most before it stops: enough to sort out one page despite any reordering. */
const READ_COLLECT_LIMIT = MAX_EVENT_READ_EVENTS * 4;

/**
 * Turns the matter.js controller's managed subscriptions into the sidecar's event stream: attribute reports of the
 * profile clusters (`device.state`), every Matter event (`device.event`) and the subscription health of each node
 * (`subscription.report`). matter.js subscribes to each commissioned node itself (all attributes, urgent events, from
 * the last event number it saw) and re-establishes the subscription after a loss.
 */
export class SubscriptionMonitor {
  readonly #trackers = new Map<ClientNode, { tracker: NodeHealthTracker; dispose: Disposer }>();
  /** Faults read from the storage, applied to a node's tracker when it is created. */
  #faults = new Map<string, DeviceFault>();
  readonly #now: () => Date;

  constructor(private readonly options: MonitorOptions) {
    this.#now = options.now ?? (() => new Date());
  }

  /** The faults the storage holds, after it was attached. */
  restoreFaults(faults: ReadonlyMap<string, string>): void {
    this.#faults = new Map([...faults] as [string, DeviceFault][]);
    // A node watched while the controller resumed may hold what an earlier storage said.
    for (const { tracker } of this.#trackers.values()) {
      this.#report(tracker.setFault(this.#faults.get(tracker.nodeId) ?? null));
    }
  }

  #report(report: NodeHealth | null): void {
    if (report) this.options.publish.health(report);
  }

  #sweep(): void {
    for (const [peer, { tracker }] of this.#trackers) {
      try {
        this.#report(tracker.update(this.#facts(peer), 'unknown'));
      } catch {
        // A peer being torn down is dropped by its delete notification.
      }
    }
  }

  /** Observes one controller node; called before it starts. Returns the release for when it stops. */
  observe(node: ServerNode): Disposer {
    const disposers: Disposer[] = [];
    let disposed = false;
    const changes = node.env.get(ChangeNotificationService);
    const onChange = (change: ChangeNotificationService.Change) => {
      try {
        this.#onChange(change);
      } catch (error) {
        this.options.logger('warn', 'a Matter report could not be forwarded', { error: (error as Error).name });
      }
    };
    changes.change.on(onChange);
    disposers.push(() => changes.change.off(onChange));
    const watchPeers = () => {
      for (const peer of node.peers) this.#watch(peer);
      // A peer is announced while it is still being constructed; its state is readable only afterwards. Once this node
      // stopped, a late construction must not leave a tracker behind.
      const added = (peer: ClientNode) => {
        Promise.resolve(peer.construction).then(
          () => disposed || this.#watch(peer),
          () => undefined,
        );
      };
      node.peers.added.on(added);
      disposers.push(() => node.peers.added.off(added));
    };
    if (node.lifecycle.isReady) watchPeers();
    else {
      node.lifecycle.ready.once(watchPeers);
      disposers.push(() => node.lifecycle.ready.off(watchPeers));
    }
    const sweep = setInterval(() => this.#sweep(), this.options.sweepMs ?? SWEEP_MS);
    sweep.unref();
    disposers.push(() => clearInterval(sweep));
    return () => {
      disposed = true;
      for (const dispose of disposers.splice(0)) dispose();
      for (const [peer, entry] of [...this.#trackers]) {
        entry.dispose();
        this.#trackers.delete(peer);
      }
    };
  }

  /** Health of every node the controller observes. */
  list(peers: Iterable<ClientNode>): NodeHealth[] {
    return [...peers].flatMap((peer) => {
      const health = this.health(peer);
      return health ? [health] : [];
    });
  }

  health(peer: ClientNode): NodeHealth | null {
    const entry = this.#trackers.get(peer) ?? this.#watch(peer);
    if (!entry) return null;
    // A read may be the first to see a change; the next sweep then finds nothing new to publish.
    this.#report(entry.tracker.update(this.#facts(peer), 'unknown'));
    return entry.tracker.current();
  }

  /** The profile-cluster values matter.js holds for the node now, with its health. */
  snapshot(peer: ClientNode): NodeStateSnapshot | null {
    const health = this.health(peer);
    if (!health) return null;
    const attributes: NodeStateSnapshot['attributes'] = [];
    let truncated = false;
    for (const endpoint of peer.endpoints as Iterable<Endpoint>) {
      const supported = endpoint.behaviors.supported as Record<string, BehaviorLike>;
      for (const [name, behavior] of Object.entries(supported)) {
        const cluster = behavior.cluster;
        if (!cluster?.attributes) continue;
        const state = (endpoint.state as Record<string, Record<string, unknown> | undefined>)[name];
        if (!state) continue;
        for (const [property, attribute] of Object.entries(cluster.attributes)) {
          if (!attribute || !isProfileAttribute(cluster.id, attribute.id)) continue;
          const normalized = toJsonValue(state[property]);
          if (!normalized.ok) continue;
          if (attributes.length >= MAX_SNAPSHOT_ATTRIBUTES) {
            truncated = true;
            continue;
          }
          attributes.push({
            endpointId: endpoint.number,
            clusterId: cluster.id,
            attributeId: attribute.id,
            value: normalized.value as NodeStateSnapshot['attributes'][number]['value'],
          });
        }
      }
    }
    return {
      fabricId: health.fabricId,
      nodeId: health.nodeId,
      health,
      attributes,
      truncated,
      takenAt: this.#now().toISOString(),
    };
  }

  /**
   * Reads the events the node still holds from `eventMin` on. Answers at once, without contacting the device, when the
   * node is not connected (asleep or unreachable), and within `deadlineMs` otherwise.
   */
  async readEvents(
    peer: ClientNode,
    eventMin: bigint,
    deadlineMs: number,
    signal?: AbortSignal,
  ): Promise<EventReadResult> {
    const health = this.health(peer);
    if (!health) throw new Error('The sidecar has no fabric.');
    const base = {
      fabricId: health.fabricId,
      nodeId: health.nodeId,
      eventMin: eventMin.toString(),
      oldestEventNumber: null,
      newestEventNumber: null,
      hasMore: false,
      events: [],
    };
    if (health.connectionState !== 'connected') {
      return { ...base, status: 'unavailable', reason: health.intermittent ? 'asleep' : 'unreachable' };
    }
    let expired = false;
    const read = async () => {
      const found: DeviceEventPayload[] = [];
      const request = Read({
        fabricFilter: true,
        events: [{}],
        eventFilters: [{ eventMin: EventNumber(eventMin) }],
      });
      for await (const chunk of peer.interaction.read(request)) {
        for await (const report of chunk) {
          if (report.kind !== 'event-value') continue;
          const occurrence = report as unknown as {
            path: { endpointId: number; clusterId: number; eventId: number };
            number: bigint | number;
            priority: number;
            epochTimestamp?: number | bigint;
            systemTimestamp?: number | bigint;
            value: unknown;
          };
          // Devices report events in event-number order, so a few pages' worth is plenty to sort one page from and to
          // know there is more. Leaving the loop ends the read: a long buffer is neither held in memory nor read on
          // after the deadline.
          if (found.length > READ_COLLECT_LIMIT || expired) return found;
          found.push(
            this.#eventPayload(health.fabricId, health.nodeId, {
              endpointId: occurrence.path.endpointId,
              clusterId: occurrence.path.clusterId,
              eventId: occurrence.path.eventId,
              number: BigInt(occurrence.number),
              priority: occurrence.priority,
              epochMs: occurrence.epochTimestamp,
              systemMs: occurrence.systemTimestamp,
              payload: occurrence.value,
              source: 'read',
              device: deviceFactsOf(peer, occurrence.path.endpointId),
            }),
          );
        }
      }
      return found;
    };
    let events: DeviceEventPayload[];
    try {
      events = await withTimeout(read(), deadlineMs, signal);
    } catch (error) {
      expired = true;
      return { ...base, status: 'unavailable', reason: isStepTimeout(error) ? 'timeout' : 'unreachable' };
    }
    events.sort((left, right) => (BigInt(left.eventNumber) < BigInt(right.eventNumber) ? -1 : 1));
    const hasMore = events.length > MAX_EVENT_READ_EVENTS;
    const returned = events.slice(0, MAX_EVENT_READ_EVENTS);
    const oldest = returned[0]?.eventNumber ?? null;
    const newest = returned.at(-1)?.eventNumber ?? null;
    // Event numbers never repeat on a device, so a first number above eventMin means older events are gone.
    const lost = oldest !== null && BigInt(oldest) > eventMin;
    return {
      ...base,
      status: lost ? 'truncated' : 'complete',
      reason: null,
      oldestEventNumber: oldest,
      newestEventNumber: newest,
      hasMore,
      events: returned,
    };
  }

  #watch(peer: ClientNode): { tracker: NodeHealthTracker; dispose: Disposer } | undefined {
    const existing = this.#trackers.get(peer);
    if (existing) return existing;
    let nodeId: string | undefined;
    try {
      nodeId = nodeIdOf(peer);
    } catch {
      // Not constructed yet, or being torn down.
      return undefined;
    }
    if (nodeId === undefined) return undefined;
    const tracker = new NodeHealthTracker(this.options.fabricId, nodeId, this.#now, () => deviceFactsOf(peer, 0));
    const fault = this.#faults.get(nodeId);
    if (fault) tracker.setFault(fault);
    const disposers: Disposer[] = [];
    const refresh = (reason: NodeHealth['reason']) => {
      this.#report(tracker.update(this.#facts(peer), reason));
    };
    const onConnection = (state: NodeConnectionState) =>
      refresh(REASON_FOR_STATE[CONNECTION_STATES[state] ?? 'disconnected']);
    peer.lifecycle.connectionStateChanged.on(onConnection);
    disposers.push(() => peer.lifecycle.connectionStateChanged.off(onConnection));
    try {
      const events = peer.eventsOf(NetworkClient);
      const onStatus = (active: boolean) => refresh(active ? 'subscription_established' : 'subscription_lost');
      const onAlive = () => {
        const report = tracker.alive();
        if (report) this.options.publish.health(report);
      };
      events.subscriptionStatusChanged.on(onStatus);
      events.subscriptionAlive.on(onAlive);
      disposers.push(() => {
        events.subscriptionStatusChanged.off(onStatus);
        events.subscriptionAlive.off(onAlive);
      });
    } catch {
      // A peer without the network client (a group) has no subscription to watch.
    }
    const icd = peer.eventsOf as (
      type: unknown,
    ) => Record<string, { on(f: () => void): void; off(f: () => void): void }>;
    try {
      const { IcdClient } = require('@matter/main/node') as { IcdClient?: { id: string } };
      if (IcdClient && peer.behaviors.has(IcdClient as never)) {
        const icdEvents = icd.call(peer, IcdClient);
        // Marked, not updated: a missed check-in changes no tracked fact, yet it is why the node counts as gone.
        const onMissed = () => this.#report(tracker.mark('check_in_missed'));
        const onCheckIn = () => {
          const report = tracker.alive('checked_in');
          if (report) this.options.publish.health(report);
        };
        icdEvents.checkInMissed?.on(onMissed);
        icdEvents.checkedIn?.on(onCheckIn);
        disposers.push(() => {
          icdEvents.checkInMissed?.off(onMissed);
          icdEvents.checkedIn?.off(onCheckIn);
        });
      }
    } catch {
      // No ICD client: the device is not an intermittently connected device.
    }
    const entry = {
      tracker,
      dispose: () => {
        for (const dispose of disposers.splice(0)) dispose();
      },
    };
    this.#trackers.set(peer, entry);
    tracker.update(this.#facts(peer), 'unknown');
    return entry;
  }

  #facts(peer: ClientNode): HealthFacts {
    const subscriptionActive = this.#subscriptionActive(peer);
    return {
      connectionState: CONNECTION_STATES[peer.lifecycle.connectionState] ?? 'disconnected',
      subscriptionActive,
      maxIntervalSec: subscriptionActive ? this.#maxInterval(peer) : null,
      intermittent: this.#intermittent(peer),
      icd: this.#icd(peer),
    };
  }

  #subscriptionActive(peer: ClientNode): boolean {
    try {
      const internals = peer.behaviors.internalsOf(NetworkClient) as {
        activeSubscription?: { active?: { value?: boolean } };
      };
      const subscription = internals.activeSubscription;
      if (!subscription) return false;
      return subscription.active === undefined ? true : subscription.active.value === true;
    } catch {
      return false;
    }
  }

  #maxInterval(peer: ClientNode): number | null {
    try {
      const internals = peer.behaviors.internalsOf(NetworkClient) as { activeSubscription?: { maxInterval?: unknown } };
      const seconds = integerOrNull(internals.activeSubscription?.maxInterval, 0xffff);
      return seconds === null || seconds < 1 ? null : seconds;
    } catch {
      return null;
    }
  }

  #intermittent(peer: ClientNode): boolean {
    try {
      const properties = ClientNodePhysicalProperties(peer);
      return properties.isIntermittentlyConnected || properties.isThreadSleepyEndDevice === true;
    } catch {
      return false;
    }
  }

  #icd(peer: ClientNode): IcdFacts | null {
    const state = peer.state as Record<string, Record<string, unknown> | undefined>;
    const management = state.icdManagement;
    if (!management) return null;
    const commissioning = (state.commissioning ?? {}) as {
      reportedSessionParameters?: { idleInterval?: unknown; activeInterval?: unknown };
      advertisedIntervals?: { idleInterval?: unknown; activeInterval?: unknown };
    };
    const intervals = commissioning.reportedSessionParameters ?? commissioning.advertisedIntervals;
    const mode = management.operatingMode;
    return {
      operatingMode: mode === 1 ? 'lit' : mode === 0 ? 'sit' : null,
      idleModeDurationSec: integerOrNull(management.idleModeDuration),
      maximumCheckInBackoffSec: integerOrNull(management.maximumCheckInBackoff),
      activeModeDurationMs: integerOrNull(management.activeModeDuration),
      checkInRegistered: state.icd?.key !== undefined && state.icd?.key !== null,
      sessionIdleIntervalMs: integerOrNull(intervals?.idleInterval),
      sessionActiveIntervalMs: integerOrNull(intervals?.activeInterval),
    };
  }

  #onChange(change: ChangeNotificationService.Change) {
    const peer = peerOf(change.endpoint);
    if (!peer) return;
    if (change.kind === 'delete') {
      if ((change.endpoint as unknown) !== peer) return;
      const entry = this.#trackers.get(peer);
      if (!entry) return;
      const report = entry.tracker.mark('peer_left');
      if (report) this.options.publish.health(report);
      entry.dispose();
      this.#trackers.delete(peer);
      return;
    }
    const entry = this.#watch(peer);
    const fabricId = this.options.fabricId();
    if (!entry || fabricId === null) return;
    const target = { peer, endpoint: change.endpoint, fabricId, nodeId: entry.tracker.nodeId };
    if (change.kind === 'readable') {
      // A new endpoint's first values: the initial read of a new node, or its structure loaded from storage.
      const supported = change.endpoint.behaviors.supported as Record<string, BehaviorLike>;
      for (const [id, behavior] of Object.entries(supported)) {
        if (behavior.cluster) this.#forwardUpdate(target, id, behavior.cluster, undefined, true);
      }
      return;
    }
    const cluster = (change.behavior as unknown as BehaviorLike).cluster;
    if (!cluster) return;
    entry.tracker.reported();
    const priming = !this.#subscriptionActive(peer);
    if (change.kind === 'update') {
      const behaviorId = (change.behavior as unknown as BehaviorLike).id;
      this.#forwardUpdate(target, behaviorId, cluster, change.properties, priming);
      return;
    }
    const number = BigInt(change.number);
    entry.tracker.sawEvent(number);
    const timestamp = Number(change.timestamp);
    const payload = this.#eventPayload(fabricId, entry.tracker.nodeId, {
      endpointId: change.endpoint.number,
      clusterId: cluster.id,
      eventId: change.event.id,
      number,
      priority: change.priority,
      epochMs: change.timestampKind === 'epoch' ? timestamp : undefined,
      systemMs: change.timestampKind === 'system' ? timestamp : undefined,
      payload: change.payload,
      source: 'subscription',
      priming,
      device: deviceFactsOf(peer, change.endpoint.number),
    });
    this.options.publish.event(payload);
    // A priming event may be long past: only what is watched live raises or clears a fault.
    if (!priming) this.#applyFault(entry.tracker, payload);
    if (cluster.id === BASIC_INFORMATION && (change.event.id === LEAVE_EVENT || change.event.id === START_UP_EVENT)) {
      const report = entry.tracker.mark(change.event.id === LEAVE_EVENT ? 'peer_left' : 'node_restarted');
      if (report) this.options.publish.health(report);
    }
  }

  #applyFault(tracker: NodeHealthTracker, event: DeviceEventPayload): void {
    const fault = faultOf(event);
    if (fault === undefined || fault === tracker.fault) return;
    if (fault === null) this.#faults.delete(tracker.nodeId);
    else this.#faults.set(tracker.nodeId, fault);
    this.options.persistFault?.(tracker.nodeId, fault)?.catch(() => undefined);
    this.#report(tracker.setFault(fault));
  }

  #forwardUpdate(
    target: { peer: ClientNode; endpoint: Endpoint; fabricId: string; nodeId: string },
    behaviorId: string,
    cluster: ClusterLike,
    changed: string[] | undefined,
    priming: boolean,
  ) {
    const { peer, fabricId, nodeId } = target;
    const attributes = cluster.attributes ?? {};
    const properties = changed ?? Object.keys(attributes);
    const state = (target.endpoint.state as Record<string, Record<string, unknown> | undefined>)[behaviorId];
    if (!state) return;
    const maxInterval = priming ? null : this.#maxInterval(peer);
    const observedAt = this.#now().toISOString();
    for (const property of properties) {
      const attribute = attributes[property];
      if (!attribute || !isProfileAttribute(cluster.id, attribute.id)) continue;
      const normalized = toJsonValue(state[property]);
      if (!normalized.ok) continue;
      this.options.publish.state({
        fabricId,
        nodeId,
        endpointId: target.endpoint.number,
        clusterId: cluster.id,
        attributeId: attribute.id,
        value: normalized.value as DeviceStatePayload['value'],
        observedAt,
        source: 'subscription_report',
        device: deviceFactsOf(peer, target.endpoint.number),
        ...(maxInterval !== null && maxInterval <= STATE_MAX_INTERVAL_CAP ? { maxIntervalSec: maxInterval } : {}),
        ...(priming ? { priming: true as const } : {}),
      });
    }
  }

  #eventPayload(
    fabricId: string,
    nodeId: string,
    occurrence: {
      endpointId: number;
      clusterId: number;
      eventId: number;
      number: bigint;
      priority: number;
      epochMs?: number | bigint;
      systemMs?: number | bigint;
      payload: unknown;
      source: DeviceEventPayload['source'];
      priming?: boolean;
      device?: DeviceFacts;
    },
  ): DeviceEventPayload {
    const epoch = occurrence.epochMs === undefined ? null : Number(occurrence.epochMs);
    const system = occurrence.systemMs === undefined ? null : Number(occurrence.systemMs);
    return {
      fabricId,
      nodeId,
      endpointId: occurrence.endpointId,
      clusterId: occurrence.clusterId,
      eventId: occurrence.eventId,
      eventNumber: occurrence.number.toString(),
      priority: PRIORITIES[occurrence.priority] ?? 'info',
      deviceTimestamp: epoch !== null && Number.isFinite(epoch) && epoch > 0 ? new Date(epoch).toISOString() : null,
      systemTimestampMs: system !== null && Number.isSafeInteger(system) && system >= 0 ? system : null,
      receivedAt: this.#now().toISOString(),
      data: toEventData(occurrence.payload),
      source: occurrence.source,
      ...(occurrence.priming ? { priming: true as const } : {}),
      ...(occurrence.device ? { device: occurrence.device } : {}),
    };
  }
}
