// Starts flows from Matter devices: a value that changed or crossed a limit, a door lock event, a health change. Every
// trigger node keeps its own memory of what it last judged, in this process only (ATT-1505: no table of last values).
// The nodes are judged in report order; the flows they start run on their own, so a long one holds up nothing.
import type { NodeHealth } from '@attraccess/matter-contract';
import type { PluginContext } from '@attraccess/plugins-backend-sdk';
import {
  Inject,
  Injectable,
  type OnApplicationBootstrap,
  type OnModuleDestroy,
  type OnModuleInit,
} from '@nestjs/common';
import type { HealthState } from '../../shared/devices';
import {
  CLUSTER,
  decodeLockEvent,
  lockEventRef,
  type Derivation,
  type LockEventDefinition,
} from '../../shared/profiles';
import { MatterChangeBus, type MatterDeviceEvent } from '../devices/change-bus';
import { PLUGIN_CONTEXT } from '../plugin-context';
import { judge, type Memory, type StartRule } from './condition';
import type { DeviceModel } from './device-model';
import { MatterDeviceWatchService, type DeviceUpdate } from './device-watch.service';
import { MATTER_EVENT_NODE_TYPE, MATTER_HEALTH_CHANGED_NODE_TYPE, MATTER_STATE_CHANGED_NODE_TYPE } from './node-types';
import { endpointIdOf, isComputed, nodeIdOf } from './offers';
import { stateOutput, type EventOutput, type HealthOutput, type StateChangedOutput } from './output';
import type { Reading } from './reading';
import {
  eventOf,
  healthRuleOf,
  onlyOf,
  startRuleOf,
  targetOf,
  type Config,
  type HealthRule,
  type Target,
} from './state-config';

/** The saved nodes are looked up again at most this often while the device stream is busy. */
export const NODES_FRESH_MS = 2_000;
/** And this often without any report, so a new node's device is read before something happens to it. */
const REFRESH_EVERY_MS = 10_000;
/** A node starts no more flows while this many of its runs are unfinished, so waiting runs cannot pile up for ever. */
export const MAX_UNFINISHED_RUNS = 1_000;
/** Saving a flow validates its nodes first: they are stored moments later. */
const AFTER_SAVE_MS = 1_000;

type Common = {
  id: string;
  type: string;
  signature: string;
  nodeId: string;
  startup: boolean;
  runs: number;
  full: boolean;
};
type StateTrigger = Common & {
  kind: 'state';
  target: Target;
  rule: StartRule;
  checkCurrent: boolean;
  memory: Memory | null;
};
type EventTrigger = Common & {
  kind: 'event';
  endpointId: number;
  event: LockEventDefinition;
  only: string | undefined;
  includeMissed: boolean;
};
type HealthTrigger = Common & { kind: 'health'; rule: HealthRule; known: HealthState | null };
type Trigger = StateTrigger | EventTrigger | HealthTrigger;

const TYPES = [MATTER_STATE_CHANGED_NODE_TYPE, MATTER_EVENT_NODE_TYPE, MATTER_HEALTH_CHANGED_NODE_TYPE] as const;

/** A saved trigger node as it is judged; null when it is not completely configured. */
function triggerOf(type: string, id: string, config: Config, startup: boolean): Trigger | null {
  const nodeId = nodeIdOf(config);
  if (!nodeId) return null;
  const common = { id, type, signature: JSON.stringify(config), nodeId, startup, runs: 0, full: false };
  if (type === MATTER_STATE_CHANGED_NODE_TYPE) {
    const target = targetOf(config);
    const rule = target && startRuleOf(config, target.offered);
    if (!target || !rule) return null;
    return { ...common, kind: 'state', target, rule, checkCurrent: config.checkCurrent === true, memory: null };
  }
  if (type === MATTER_EVENT_NODE_TYPE) {
    const [endpointId, event] = [endpointIdOf(config), eventOf(config)];
    const only = event ? onlyOf(config, event) : null;
    if (endpointId === null || !event || only === null) return null;
    return { ...common, kind: 'event', endpointId, event, only, includeMissed: config.includeMissed === true };
  }
  const rule = healthRuleOf(config);
  return rule && { ...common, kind: 'health', rule, known: null };
}

/** What the plugin only learns by watching (a lock's alarm, its last change): nothing reported yet is known, not unknown. */
const WATCHED_ONLY: ReadonlySet<Derivation> = new Set<Derivation>([
  'lockAlarm',
  'lockLastChange',
  'batteryLastReplaced',
]);

@Injectable()
export class MatterFlowTriggerService implements OnModuleInit, OnApplicationBootstrap, OnModuleDestroy {
  private triggers = new Map<string, Trigger>();
  private readonly releases = new Map<string, () => void>();
  private readonly stops: (() => void)[] = [];
  private readonly timers = new Set<NodeJS.Timeout>();
  private refreshing: Promise<void> | undefined;
  private refreshedAt = -Infinity;
  /** Whether the saved nodes were read once: the nodes of that first time were there before the plugin started. */
  private started = false;
  private closed = false;
  private markStarted: () => void = () => undefined;
  private readonly firstRead = new Promise<void>((resolve) => (this.markStarted = resolve));

  constructor(
    @Inject(PLUGIN_CONTEXT) private readonly context: PluginContext,
    @Inject(MatterDeviceWatchService) private readonly devices: MatterDeviceWatchService,
    @Inject(MatterChangeBus) private readonly bus: Pick<MatterChangeBus, 'isDeparting'>,
  ) {}

  /** The sidecar can connect long before the host lets flows start: what it sends until then waits. */
  onModuleInit(): void {
    if (!this.context.flows) return;
    this.stops.push(this.devices.onUpdate((model, update) => this.judgeUpdate(model, update)));
    this.devices.setGate(() => {
      if (!this.started) return this.firstRead;
      // Only a flow being saved holds up the reports: the lookup shares the host's queue with every flow start.
      if (this.refreshedAt === -Infinity) return this.refresh();
      if (Date.now() - this.refreshedAt >= NODES_FRESH_MS) void this.refresh();
      return undefined;
    });
  }

  onApplicationBootstrap(): void {
    if (!this.context.flows) return;
    const timer = setInterval(() => void this.refresh(), REFRESH_EVERY_MS);
    timer.unref();
    this.stops.push(() => clearInterval(timer));
    void this.refresh();
  }

  onModuleDestroy(): void {
    this.closed = true;
    this.markStarted();
    for (const stop of this.stops.splice(0)) stop();
    for (const timer of this.timers) clearTimeout(timer);
    for (const release of this.releases.values()) release();
    this.releases.clear();
    this.triggers.clear();
  }

  /** A flow with a Matter trigger is being saved. */
  nodesChanging(): void {
    this.refreshedAt = -Infinity;
    if (this.closed || this.timers.size > 0) return;
    const timer = setTimeout(() => {
      this.timers.delete(timer);
      void this.refresh();
    }, AFTER_SAVE_MS);
    timer.unref();
    this.timers.add(timer);
  }

  /** Reads the saved trigger nodes of every enabled flow. Never throws: the known nodes stand when it fails. */
  refresh(): Promise<void> {
    this.refreshing ??= this.readNodes()
      .catch((error) => this.context.logger.warn?.(`The Matter flow nodes could not be read: ${String(error)}`))
      .finally(() => {
        this.refreshedAt = Date.now();
        this.refreshing = undefined;
      });
    return this.refreshing;
  }

  private async readNodes(): Promise<void> {
    const startup = !this.started;
    const next = new Map<string, Trigger>();
    for (const type of TYPES) {
      // The host asks about every saved node of an enabled flow; answering no starts none.
      await this.context.flows.trigger(
        type,
        (config, id) => {
          const known = this.triggers.get(id);
          const trigger =
            known && known.type === type && known.signature === JSON.stringify(config)
              ? known
              : triggerOf(type, id, config, startup);
          if (trigger) next.set(id, trigger);
          return false;
        },
        {},
      );
    }
    if (this.closed) return;
    this.started = true;
    const added = [...next.values()].filter((trigger) => this.triggers.get(trigger.id) !== trigger);
    this.triggers = next;
    this.markStarted();
    const nodeIds = new Set([...next.values()].map((trigger) => trigger.nodeId));
    for (const nodeId of nodeIds) {
      if (!this.releases.has(nodeId)) this.releases.set(nodeId, this.devices.watch(nodeId));
    }
    for (const [nodeId, release] of this.releases) {
      if (nodeIds.has(nodeId)) continue;
      release();
      this.releases.delete(nodeId);
    }
    // What is known about the device already is the new node's baseline.
    for (const trigger of added) {
      const model = this.devices.model(trigger.nodeId);
      if (model) this.baseline(trigger, model);
    }
  }

  // --- judging -----------------------------------------------------------------------------------

  private judgeUpdate(model: DeviceModel, update: DeviceUpdate): void {
    if (update.kind === 'structure' || update.kind === 'verified') return;
    if (model.gone || this.bus.isDeparting(model.nodeId)) return;
    for (const trigger of this.triggers.values()) {
      if (trigger.nodeId !== model.nodeId) continue;
      if (update.kind === 'loaded') this.baseline(trigger, model);
      else if (trigger.kind === 'event') this.judgeEvent(trigger, model, update);
      else if (trigger.kind === 'health') {
        if (update.kind === 'health') this.judgeHealth(trigger, model, update.report);
      } else this.judgeState(trigger, model, update);
    }
  }

  /**
   * The device was read as a whole: its values were not seen changing. Its health is the sidecar's own finding, so a
   * state that differs from the known one did change; a first one is only known from now on.
   */
  private baseline(trigger: Trigger, model: DeviceModel): void {
    if (model.gone) return;
    if (trigger.kind === 'health' && model.health) this.judgeHealth(trigger, model, model.health);
    if (trigger.kind === 'state') this.judgeReading(trigger, model, this.read(trigger, model), false);
  }

  private read(trigger: StateTrigger, model: DeviceModel, update?: DeviceUpdate): Reading | null {
    const { endpointId, ref } = trigger.target;
    return model.reading(endpointId, ref, update?.kind === 'report' ? update.arrival : undefined);
  }

  private judgeState(trigger: StateTrigger, model: DeviceModel, update: DeviceUpdate): void {
    const computed = isComputed(trigger.target.offered.value);
    if (update.kind === 'report' || update.kind === 'activity') {
      const { endpointId } = trigger.target;
      const reach = update.kind === 'report' && model.decidesReach(update.arrival, endpointId);
      if (!reach && update.endpointId !== endpointId) return;
      // As below: a bridge that reaches the part again does not make its value a change seen happening.
      this.judgeReading(trigger, model, this.read(trigger, model, update), update.live && (computed || !reach));
    } else if (update.kind === 'health') {
      // A reported value that counts again only because the device is back was not seen changing.
      this.judgeReading(trigger, model, this.read(trigger, model), computed);
    }
  }

  private judgeReading(trigger: StateTrigger, model: DeviceModel, reading: Reading | null, live: boolean): void {
    if (!reading) return;
    const { derive } = trigger.target.offered.value;
    const nothingYet = derive !== undefined && WATCHED_ONLY.has(derive) && reading.reason === 'not_reported';
    // Unknown, stale and faulted values are no values: they cross nothing and change nothing that is known.
    if (!reading.available && !nothingYet) return;
    const startOnCurrent = trigger.checkCurrent && (trigger.memory !== null || trigger.startup);
    const { memory, start } = judge(trigger.rule, trigger.memory, reading.value, { live, startOnCurrent });
    trigger.memory = memory;
    if (!start) return;
    this.start(trigger, { ...stateOutput(trigger.target, reading, model), ...start });
  }

  private judgeHealth(trigger: HealthTrigger, model: DeviceModel, report: NodeHealth): void {
    // `unknown` is the sidecar not knowing, not a state of the device.
    if (report.state === 'unknown' || report.state === trigger.known) return;
    const previousState = trigger.known;
    trigger.known = report.state;
    if (previousState === null || (trigger.rule.states && !trigger.rule.states.has(report.state))) return;
    this.start(trigger, {
      nodeId: model.nodeId,
      deviceName: model.nameOf(null),
      state: report.state,
      previousState,
      reason: report.reason,
      fault: report.fault,
      since: report.stateSince,
      lastContactAt: report.lastAliveAt,
    });
  }

  private judgeEvent(trigger: EventTrigger, model: DeviceModel, update: DeviceUpdate): void {
    if (update.kind !== 'event') return;
    const observation = this.observationOf(update.event, model);
    if (observation === null || (observation === 'recovered' && !trigger.includeMissed)) return;
    const { id, event } = update.event;
    const { endpointId, clusterId, eventId } = event;
    if (endpointId !== trigger.endpointId || clusterId !== CLUSTER.doorLock || eventId !== trigger.event.id) return;
    const data = decodeLockEvent(trigger.event, event.data);
    if (trigger.only !== undefined && trigger.event.filter && data[trigger.event.filter.field] !== trigger.only) return;
    this.start(trigger, {
      eventId: id,
      event: lockEventRef(trigger.event),
      nodeId: model.nodeId,
      endpointId,
      deviceName: model.nameOf(endpointId),
      observedAt: event.deviceTimestamp ?? event.receivedAt,
      observation,
      data,
    });
  }

  /**
   * How a flow sees an event: as it happened, or found afterwards in the range the plugin had been watching. Null for one
   * from before that. What a resumed stream delivers from before this process watched the device was missed, too.
   */
  private observationOf({ observation, missed, event }: MatterDeviceEvent, model: DeviceModel) {
    if (observation !== 'live') return missed ? 'recovered' : null;
    return Date.parse(event.receivedAt) < Date.parse(model.watchedSince) ? 'recovered' : 'live';
  }

  /** Starts the node's flow on its own, only while the node is still saved the way it was judged. Never awaited. */
  private start(trigger: Trigger, matter: StateChangedOutput | EventOutput | HealthOutput): void {
    if (trigger.runs >= MAX_UNFINISHED_RUNS) {
      if (!trigger.full) {
        this.context.logger.warn?.(
          `The Matter trigger node ${trigger.id} starts no more flows until some of its ${MAX_UNFINISHED_RUNS} runs end.`,
        );
      }
      trigger.full = true;
      return;
    }
    trigger.runs += 1;
    this.context.flows
      .trigger(trigger.type, (config, id) => id === trigger.id && JSON.stringify(config) === trigger.signature, {
        matter,
      })
      .catch((error) => this.context.logger.warn?.(`A flow could not be started by Matter: ${String(error)}`))
      .finally(() => {
        trigger.runs -= 1;
        if (trigger.runs < MAX_UNFINISHED_RUNS / 2) trigger.full = false;
      });
  }
}
