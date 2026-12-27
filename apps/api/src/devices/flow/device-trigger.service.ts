// Starts flows from devices: a state that changed or crossed a limit, an event, a health change. Every trigger node
// keeps its own memory of what it last judged, in this process only. Updates are judged in the order the provider
// reports them; the flows they start run on their own, so a long one holds up nothing. Only the instance that holds a
// provider's lock judges, and a new holder starts from what it finds as the baseline.
import type { DeviceReading } from '@attraccess/plugins-backend-sdk';
import { isCustomDeviceProvider, ResourceFlowNodeType, type FlowNodeRecord } from '@attraccess/application-models';
import { Inject, Injectable, Logger, type OnApplicationBootstrap, type OnModuleDestroy } from '@nestjs/common';
import { OnEvent } from '@nestjs/event-emitter';
import { FlowDefinitionsChangedEvent } from '../../resources/flows/events/flow-definitions-changed.event';
import { FLOW_TRIGGER_STORE, type FlowTriggerStore } from '../../resources/flows/flow-trigger-store.port';
import { DeviceEvaluatorService } from '../device-evaluator.service';
import { DeviceWatchService, type DeviceUpdate } from '../device-watch.service';
import { judge, type Memory } from '../model/condition';
import { partOf, stateOf, type DeviceModel } from '../model/device-model';
import {
  asksDevice,
  deviceRefOf,
  eventKeyOf,
  healthRuleOf,
  labelOf,
  optionalAmount,
  partKeyOf,
  passesFilters,
  startRuleOf,
  stateRefOf,
  waitForOf,
  type Config,
  type DeviceRef,
  type HealthRule,
} from '../model/node-config';
import {
  deviceResult,
  stateResult,
  type EventResult,
  type HealthResult,
  type StateChangedResult,
} from '../model/node-result';
import type { DeviceHealthState, DeviceStateRef } from '@attraccess/plugins-backend-sdk';

/** Saved nodes are looked up this often: another instance may have saved a flow. */
const REFRESH_EVERY_MS = 10_000;
/** A node starts no more flows while this many of its runs are unfinished, so waiting runs cannot pile up for ever. */
export const MAX_UNFINISHED_RUNS = 1_000;
/** How many IDs of started events a node remembers. */
const REMEMBERED_EVENTS = 500;

/** Attraccess lost the MQTT server of the device, which says nothing about the device itself. */
const CONNECTION_LOST = 'broker_disconnected';

/** Timers cannot run longer; one that ends too early starts the next. */
const LONGEST_TIMER_MS = 2 ** 31 - 1;

export const DEVICE_TRIGGER_TYPES = [
  ResourceFlowNodeType.INPUT_DEVICE_STATE_CHANGED,
  ResourceFlowNodeType.INPUT_DEVICE_EVENT,
  ResourceFlowNodeType.INPUT_DEVICE_HEALTH_CHANGED,
] as const;
/** Nodes that take a value a provider may only ever push: it has to be heard before they run. */
const LISTENING_TYPES = [
  ResourceFlowNodeType.PROCESSING_DEVICE_READ_STATE,
  ResourceFlowNodeType.PROCESSING_DEVICE_WAIT,
];

/** Starts a flow at one of its trigger nodes. */
export const DEVICE_FLOW_STARTER = Symbol.for('attraccess.devices.flow-starter');
export interface DeviceFlowStarter {
  startFlow(node: FlowNodeRecord, data: { payload: object }): Promise<unknown>;
}

type Common = DeviceRef & {
  id: string;
  signature: string;
  config: Config;
  label: string;
  /** Its first value is the one found after nobody judged for a while, not that of a node somebody just saved. */
  startup: boolean;
  runs: number;
  full: boolean;
};
type StateTrigger = Common & {
  kind: 'state';
  ref: DeviceStateRef;
  checkCurrent: boolean;
  minimumIntervalMs: number;
  memory: Memory | null;
  startedAt: number | null;
  /** Judges a crossing again that fell into the minimum interval. */
  later: NodeJS.Timeout | null;
};
type EventTrigger = Common & {
  kind: 'event';
  part: string;
  event: string;
  includeMissed: boolean;
  seen: Set<string>;
};
type HealthTrigger = Common & {
  kind: 'health';
  rule: HealthRule;
  checkCurrent: boolean;
  ignoreConnectionLoss: boolean;
  known: DeviceHealthState | null;
};
type Trigger = StateTrigger | EventTrigger | HealthTrigger;

/** A saved trigger node as it is judged; null when it is not completely configured. */
function triggerOf({ id, type, data }: FlowNodeRecord, signature: string, startup: boolean): Trigger | null {
  const config: Config = data ?? {};
  const [device, label] = [deviceRefOf(config), labelOf(config)];
  if (!device || !label) return null;
  const common: Common = { ...device, id, signature, config, label, startup, runs: 0, full: false };
  if (type === ResourceFlowNodeType.INPUT_DEVICE_STATE_CHANGED) {
    const ref = stateRefOf(config);
    const seconds = optionalAmount(config.minimumInterval);
    if (!ref || seconds === null) return null;
    return {
      ...common,
      kind: 'state',
      ref,
      checkCurrent: config.checkCurrent === true,
      minimumIntervalMs: seconds * 1_000,
      memory: null,
      startedAt: null,
      later: null,
    };
  }
  if (type === ResourceFlowNodeType.INPUT_DEVICE_EVENT) {
    const [part, event] = [partKeyOf(config), eventKeyOf(config)];
    if (!part || !event) return null;
    return { ...common, kind: 'event', part, event, includeMissed: config.includeMissed === true, seen: new Set() };
  }
  const rule = healthRuleOf(config);
  return (
    rule && {
      ...common,
      kind: 'health',
      rule,
      checkCurrent: config.checkCurrent === true,
      // Others may give the same reason, but have no such setting.
      ignoreConnectionLoss: isCustomDeviceProvider(device.provider) && config.ignoreConnectionLoss === true,
      known: null,
    }
  );
}

function forgetLater(trigger: Trigger): void {
  if (trigger.kind !== 'state' || trigger.later === null) return;
  clearTimeout(trigger.later);
  trigger.later = null;
}

const deviceKey = ({ provider, deviceId }: DeviceRef) => JSON.stringify([provider, deviceId]);

type Wanted = DeviceRef & { states: Map<string, DeviceStateRef>; health: boolean };
type Lease = { focus: string; release: () => void };

@Injectable()
export class DeviceTriggerService implements OnApplicationBootstrap, OnModuleDestroy {
  private readonly logger = new Logger(DeviceTriggerService.name);
  private triggers = new Map<string, Trigger>();
  /** The states of devices that read and wait nodes take from what is pushed. */
  private listened = new Map<string, DeviceRef & { states: (DeviceStateRef & { config: Config })[] }>();
  private readonly leases = new Map<string, Lease>();
  private settling = false;
  private unsettled = false;
  private readonly stops: (() => void)[] = [];
  private refreshing: Promise<void> | undefined;
  private again = false;
  private started = false;
  private closed = false;

  constructor(
    @Inject(FLOW_TRIGGER_STORE)
    private readonly store: Pick<FlowTriggerStore, 'findTriggerNodes' | 'findTriggerNode'>,
    @Inject(DEVICE_FLOW_STARTER) private readonly flows: DeviceFlowStarter,
    private readonly devices: DeviceWatchService,
    private readonly evaluator: DeviceEvaluatorService,
  ) {}

  onApplicationBootstrap(): void {
    this.stops.push(
      this.devices.onUpdate((model, update) => this.judgeUpdate(model, update)),
      this.evaluator.onChange((provider, holds, atOnce) => this.evaluationChanged(provider, holds, atOnce)),
    );
    const timer = setInterval(() => void this.refresh(), REFRESH_EVERY_MS);
    timer.unref?.();
    this.stops.push(() => clearInterval(timer));
    void this.refresh();
  }

  onModuleDestroy(): void {
    this.closed = true;
    for (const stop of this.stops.splice(0)) stop();
    for (const { release } of this.leases.values()) release();
    this.leases.clear();
    for (const trigger of this.triggers.values()) forgetLater(trigger);
    this.triggers.clear();
  }

  @OnEvent(FlowDefinitionsChangedEvent.EVENT_NAME)
  flowsChanged(): void {
    if (this.started) void this.refresh();
  }

  /** Reads the saved nodes of every enabled flow. Never throws: the known nodes stand when it fails. */
  refresh(): Promise<void> {
    if (this.refreshing) {
      // Something may have been saved after the running look at the nodes.
      this.again = true;
      return this.refreshing;
    }
    this.refreshing = (async () => {
      do {
        this.again = false;
        try {
          await this.readNodes();
        } catch (error) {
          this.logger.warn(`The device nodes of the flows could not be read: ${String(error)}`);
        }
      } while (this.again && !this.closed);
    })().finally(() => (this.refreshing = undefined));
    return this.refreshing;
  }

  private async readNodes(): Promise<void> {
    const startup = !this.started;
    const [triggerNodes, listeningNodes] = await Promise.all([
      Promise.all(DEVICE_TRIGGER_TYPES.map((type) => this.store.findTriggerNodes(type))),
      Promise.all(LISTENING_TYPES.map((type) => this.store.findTriggerNodes(type))),
    ]);
    if (this.closed) return;
    const next = new Map<string, Trigger>();
    for (const node of triggerNodes.flat()) {
      const signature = signatureOf(node);
      const known = this.triggers.get(node.id);
      const trigger = known?.signature === signature ? known : triggerOf(node, signature, startup);
      // Nobody judged the device a health node moved to for it: the first health counts as after an interruption, so a
      // resource that is out of order because of the device comes back, and a device that is away is reported.
      if (trigger?.kind === 'health' && known && deviceKey(known) !== deviceKey(trigger)) trigger.startup = true;
      if (trigger) next.set(node.id, trigger);
    }
    const added = [...next.values()].filter((trigger) => this.triggers.get(trigger.id) !== trigger);
    for (const trigger of this.triggers.values()) if (next.get(trigger.id) !== trigger) forgetLater(trigger);
    this.triggers = next;
    this.started = true;
    this.listened = listenedStates(listeningNodes.flat());
    this.evaluator.want(new Set([...next.values()].map(({ provider }) => provider)));
    this.settleLeases();
    // What is known about the device already is the new node's baseline.
    for (const trigger of added) {
      if (!this.evaluator.holds(trigger.provider)) continue;
      const model = this.devices.model(trigger.provider, trigger.deviceId);
      if (model) this.baseline(trigger, model);
    }
  }

  /**
   * Watches what the nodes need now. A device that answers while it is being watched calls this again: what it changed
   * is settled afterwards, so no lease gets lost.
   */
  private settleLeases(): void {
    this.unsettled = true;
    if (this.settling) return;
    this.settling = true;
    try {
      while (this.unsettled) {
        this.unsettled = false;
        this.lease(this.wantedDevices());
      }
    } finally {
      this.settling = false;
    }
  }

  /** Each device that some node names, with the states that somebody looks at. */
  private wantedDevices(): Map<string, Wanted> {
    const wanted = new Map<string, Wanted>();
    const want = (device: DeviceRef, states: readonly DeviceStateRef[], health = false) => {
      const key = deviceKey(device);
      const { provider, deviceId } = device;
      const entry = wanted.get(key) ?? { provider, deviceId, states: new Map<string, DeviceStateRef>(), health: false };
      for (const { part, state } of states) entry.states.set(JSON.stringify([part, state]), { part, state });
      entry.health ||= health;
      wanted.set(key, entry);
    };
    for (const trigger of this.triggers.values()) {
      if (!this.evaluator.holds(trigger.provider)) continue;
      want(trigger, trigger.kind === 'state' ? [trigger.ref] : [], trigger.kind === 'health');
    }
    for (const device of this.listened.values()) {
      const description = this.devices.model(device.provider, device.deviceId)?.description ?? null;
      // A state the device can be asked for is fetched when a node runs; the others must be heard all the time.
      const states = device.states.filter(({ part, state, config }) => {
        const definition = stateOf(description, part, state);
        return definition !== null && !asksDevice(config, definition);
      });
      want(device, states);
    }
    return wanted;
  }

  private lease(wanted: ReadonlyMap<string, Wanted>): void {
    for (const [key, { provider, deviceId, states, health }] of wanted) {
      const focus = [...states.entries()].sort(([a], [b]) => (a < b ? -1 : 1)).map(([, ref]) => ref);
      const signature = JSON.stringify([focus, health]);
      const held = this.leases.get(key);
      if (held?.focus === signature) continue;
      const release = this.devices.watch(provider, deviceId, focus, { health });
      this.leases.set(key, { focus: signature, release });
      held?.release();
    }
    for (const [key, { release }] of [...this.leases]) {
      if (wanted.has(key)) continue;
      this.leases.delete(key);
      release();
    }
  }

  private evaluationChanged(provider: string, holds: boolean, atOnce: boolean): void {
    if (this.closed) return;
    for (const trigger of this.triggers.values()) {
      if (trigger.provider !== provider) continue;
      // Nobody here judged meanwhile, and another instance may have: nothing known here still counts.
      if (!atOnce) trigger.startup = true;
      forgetLater(trigger);
      if (trigger.kind === 'state') trigger.memory = null;
      if (trigger.kind === 'health') trigger.known = null;
    }
    this.settleLeases();
    if (!holds) return;
    for (const trigger of this.triggers.values()) {
      const model = trigger.provider === provider && this.devices.model(provider, trigger.deviceId);
      // Judged already when the device was watched only now and answered at once.
      const judged =
        trigger.kind === 'state' ? trigger.memory !== null : trigger.kind === 'health' && trigger.known !== null;
      if (model && !judged) this.baseline(trigger, model);
      // The device may have been heard, for a wait or a read, before this instance was the one that starts flows.
      if (model && trigger.kind === 'event') {
        for (const event of this.devices.kept(provider, trigger.deviceId)) this.judgeEvent(trigger, model, event);
      }
    }
  }

  // --- judging -----------------------------------------------------------------------------------

  private judgeUpdate(model: DeviceModel, update: DeviceUpdate): void {
    // What a listening node needs depends on how the provider describes the state.
    if ((update.kind === 'snapshot' || update.kind === 'device') && this.listened.has(deviceKey(model))) {
      this.settleLeases();
    }
    if (model.gone || !this.evaluator.holds(model.provider)) return;
    for (const trigger of this.triggers.values()) {
      if (trigger.deviceId !== model.deviceId || trigger.provider !== model.provider) continue;
      if (update.kind === 'snapshot') this.baseline(trigger, model);
      else if (trigger.kind === 'event') {
        if (update.kind === 'event') this.judgeEvent(trigger, model, update.event);
      } else if (trigger.kind === 'health') {
        if (update.kind === 'health') this.judgeHealth(trigger, model);
      } else if (update.kind === 'readings') {
        const { part, state } = trigger.ref;
        if (!update.changes.some((change) => change.part === part && change.state === state)) continue;
        this.judgeReading(trigger, model, model.reading(part, state), update.live);
      }
    }
  }

  /** The device was read as a whole: its values were not seen changing. A health that differs did change. */
  private baseline(trigger: Trigger, model: DeviceModel): void {
    if (model.gone) return;
    // A device that cannot be reached has no values now, but its health is known.
    if (trigger.kind === 'health') this.judgeHealth(trigger, model);
    if (trigger.kind === 'state' && model.known && model.interruption === null) {
      this.judgeReading(trigger, model, model.reading(trigger.ref.part, trigger.ref.state), false);
    }
  }

  private judgeReading(trigger: StateTrigger, model: DeviceModel, reading: DeviceReading | null, live: boolean): void {
    if (!reading) return;
    // Unknown, stale and faulted values are no values: they cross nothing and change nothing that is known.
    if (!reading.available && reading.reason !== 'nothing_yet') return;
    const definition = stateOf(model.description, trigger.ref.part, trigger.ref.state);
    const rule = definition && startRuleOf(trigger.config, definition);
    if (!rule) return;
    const startOnCurrent = trigger.checkCurrent && (trigger.memory !== null || trigger.startup);
    const now = Date.now();
    const paused = trigger.startedAt !== null && now - trigger.startedAt < trigger.minimumIntervalMs;
    const { memory, start, held } = judge(rule, trigger.memory, reading.value, { live, startOnCurrent, paused });
    trigger.memory = memory;
    forgetLater(trigger);
    if (held && trigger.startedAt !== null) {
      this.judgeLater(trigger, trigger.startedAt + trigger.minimumIntervalMs - now);
    }
    if (!start) return;
    trigger.startedAt = now;
    const result: StateChangedResult = { ...stateResult(trigger, trigger.ref, reading, model.name), ...start };
    this.start(trigger, result);
  }

  /** A device that only reports changes says nothing more when the interval is over. */
  private judgeLater(trigger: StateTrigger, delayMs: number): void {
    trigger.later = setTimeout(
      () => {
        trigger.later = null;
        try {
          this.judgeHeld(trigger);
        } catch (error) {
          this.logger.error(`The device node ${trigger.id} could not judge a held value: ${String(error)}`);
        }
      },
      Math.min(delayMs, LONGEST_TIMER_MS),
    );
    trigger.later.unref();
  }

  private judgeHeld(trigger: StateTrigger): void {
    if (!this.evaluator.holds(trigger.provider)) return;
    const model = this.devices.model(trigger.provider, trigger.deviceId);
    if (model) this.judgeReading(trigger, model, model.reading(trigger.ref.part, trigger.ref.state), true);
  }

  private judgeHealth(trigger: HealthTrigger, model: DeviceModel): void {
    const { state, reason, since } = model.health;
    // `unknown` is nobody knowing, not a state of the device.
    if (state === 'unknown' || state === trigger.known) return;
    if (trigger.ignoreConnectionLoss && reason === CONNECTION_LOST) return;
    const previousHealth = trigger.known;
    trigger.known = state;
    const { states } = trigger.rule;
    // As for states: what is found at a start can meet a condition, but is no change.
    if (previousHealth === null && !(trigger.checkCurrent && trigger.startup && states)) return;
    if (states && !states.has(state)) return;
    const result: HealthResult = {
      ...deviceResult(trigger, model.name, null),
      health: state,
      previousHealth,
      reason,
      since,
    };
    this.start(trigger, result);
  }

  private judgeEvent(
    trigger: EventTrigger,
    model: DeviceModel,
    occurrence: Extract<DeviceUpdate, { kind: 'event' }>['event'],
  ): void {
    if (occurrence.part !== trigger.part || occurrence.event !== trigger.event) return;
    if (occurrence.missed && !trigger.includeMissed) return;
    const event = partOf(model.description, trigger.part)?.events.find(({ key }) => key === trigger.event);
    if (!event || !passesFilters(trigger.config, event, occurrence.data)) return;
    if (occurrence.id !== undefined) {
      if (trigger.seen.has(occurrence.id)) return;
      trigger.seen.add(occurrence.id);
      if (trigger.seen.size > REMEMBERED_EVENTS) trigger.seen.delete(trigger.seen.values().next().value as string);
    }
    const result: EventResult = {
      ...deviceResult(trigger, model.name, trigger.part),
      event: trigger.event,
      eventId: occurrence.id ?? null,
      data: occurrence.data,
      observedAt: occurrence.observedAt,
      observation: occurrence.missed ? 'recovered' : 'live',
    };
    this.start(trigger, result);
  }

  /** Starts the node's flow on its own, only while the node is still saved the way it was judged. Never awaited. */
  private start(trigger: Trigger, result: object): void {
    if (trigger.runs >= MAX_UNFINISHED_RUNS) {
      if (!trigger.full) {
        this.logger.warn(
          `The device node ${trigger.id} starts no more flows until some of its ${MAX_UNFINISHED_RUNS} runs end.`,
        );
      }
      trigger.full = true;
      return;
    }
    trigger.runs += 1;
    void (async () => {
      try {
        const node = await this.store.findTriggerNode(trigger.id);
        if (!node || signatureOf(node) !== trigger.signature) return;
        await this.flows.startFlow(node, { payload: { [trigger.label]: result } });
      } catch (error) {
        this.logger.warn(`The flow of the device node ${trigger.id} failed: ${String(error)}`);
      } finally {
        trigger.runs -= 1;
        if (trigger.runs < MAX_UNFINISHED_RUNS / 2) trigger.full = false;
      }
    })();
  }
}

const signatureOf = ({ type, data }: Pick<FlowNodeRecord, 'type' | 'data'>) => JSON.stringify([type, data]);

/** The devices of read and wait nodes: heard all the time, so a pushed value is known when the node runs. */
function listenedStates(nodes: readonly FlowNodeRecord[]) {
  const devices = new Map<string, DeviceRef & { states: (DeviceStateRef & { config: Config })[] }>();
  for (const { data } of nodes) {
    const config: Config = data ?? {};
    const [device, ref] = [deviceRefOf(config), stateRefOf(config)];
    if (!device) continue;
    const entry = devices.get(deviceKey(device)) ?? { ...device, states: [] };
    // A wait for an event needs the device to be heard before it starts, but no state of it.
    if (ref && waitForOf(config) === 'state') entry.states.push({ ...ref, config });
    devices.set(deviceKey(device), entry);
  }
  return devices;
}
