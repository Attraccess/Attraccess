// Starts flows when a value of a Shelly changes or crosses a limit (ATT-1566). Every node keeps its own memory of what it
// last judged, in this process only. Values are judged in the order the device gave them; the flows they start run on
// their own, each with its own pair of values, so a long flow holds up nothing.
import type { PluginContext, PluginFlowNodeReference } from '@attraccess/plugins-backend-sdk';
import { Inject, Injectable, type OnApplicationBootstrap, type OnModuleDestroy } from '@nestjs/common';
import type { Observation, WatchedDevice } from '../watch/device-watcher';
import { ShellyDeviceWatchService } from '../watch/watch.service';
import { judge, type Memory, type StartRule } from './condition';
import { SHELLY_STATE_CHANGED_NODE_TYPE } from './node-types';
import { readingOf } from './reading';
import { startRuleOf, targetOf, type Config, type Target } from './state-config';

const PLUGIN_CONTEXT = Symbol.for('attraccess.plugin.context');

/** The host does not say when a flow is saved, so the saved nodes are looked up again and again. */
export const REFRESH_EVERY_MS = 30_000;
/** Saving a flow validates its nodes first: they are stored moments later. */
export const AFTER_SAVE_MS = 1000;
/** A node starts no more flows while this many of its runs are unfinished, so waiting runs cannot pile up for ever. */
export const MAX_UNFINISHED_RUNS = 1000;

interface Trigger {
  id: string;
  signature: string;
  target: Target;
  rule: StartRule;
  checkCurrent: boolean;
  /** The node was there when the plugin started, so its first value may count as the current one. */
  startup: boolean;
  memory: Memory | null;
  /** The value was not known since it was last judged: what comes next was not seen changing. */
  interrupted: boolean;
  /** Runs that did not finish yet, and whether there were too many: it starts again once half of them ended. */
  runs: number;
  full: boolean;
}

/** A deleted resource keeps its flows, and the host still finds their nodes, but names no resource for them. */
const isOfDeletedResource = ({ resourceId, resourceName }: PluginFlowNodeReference) =>
  resourceId !== null && resourceName === null;

function triggerOf({ id, data }: PluginFlowNodeReference, startup: boolean): Trigger | null {
  const target = targetOf(data);
  const rule = target && startRuleOf(data, target.value);
  if (!target || !rule) return null;
  const checkCurrent = data.checkCurrent === true;
  const signature = JSON.stringify(data);
  const fresh = { memory: null, interrupted: true, runs: 0, full: false };
  return { id, signature, target, rule, checkCurrent, startup, ...fresh };
}

@Injectable()
export class ShellyFlowTriggerService implements OnApplicationBootstrap, OnModuleDestroy {
  private triggers = new Map<string, Trigger>();
  private interval: NodeJS.Timeout | null = null;
  private afterSave: NodeJS.Timeout | null = null;
  private refreshing: Promise<void> | null = null;
  private started = false;
  private closed = false;

  constructor(
    @Inject(PLUGIN_CONTEXT) private readonly context: PluginContext,
    @Inject(ShellyDeviceWatchService) private readonly devices: ShellyDeviceWatchService,
  ) {}

  onApplicationBootstrap(): void {
    this.devices.listen({
      onStatus: (device, observation) => {
        for (const trigger of this.of(device.id)) this.judge(trigger, device, observation);
      },
      onUnavailable: (deviceId) => {
        for (const trigger of this.of(deviceId)) trigger.interrupted = true;
      },
    });
    this.interval = setInterval(() => void this.refresh(), REFRESH_EVERY_MS);
    this.interval.unref();
    void this.refresh();
  }

  onModuleDestroy(): void {
    this.closed = true;
    if (this.interval) clearInterval(this.interval);
    if (this.afterSave) clearTimeout(this.afterSave);
    this.triggers.clear();
  }

  /** A flow with this trigger is being saved: look soon instead of at the next turn. */
  nodesChanging(): void {
    if (this.closed || this.afterSave) return;
    this.afterSave = setTimeout(() => {
      this.afterSave = null;
      void this.refresh();
    }, AFTER_SAVE_MS);
    this.afterSave.unref();
  }

  /** Reads the saved nodes and watches their devices. Never rejects: the known nodes stand when it fails. */
  refresh(): Promise<void> {
    this.refreshing ??= this.readNodes()
      .catch((error) => this.context.logger.warn?.(`The Shelly flow nodes could not be read: ${String(error)}`))
      .finally(() => (this.refreshing = null));
    return this.refreshing;
  }

  /** Nodes of switched-off flows count as well: the host tells nobody, and starts none of them. */
  private async readNodes(): Promise<void> {
    const nodes = await this.context.hostData.flows.findNodes({ type: SHELLY_STATE_CHANGED_NODE_TYPE });
    if (this.closed) return;
    const startup = !this.started;
    this.started = true;
    const next = new Map<string, Trigger>();
    const added: Trigger[] = [];
    for (const node of nodes) {
      if (isOfDeletedResource(node)) continue;
      const known = this.triggers.get(node.id);
      const same = known?.signature === JSON.stringify(node.data) ? known : null;
      const trigger = same ?? triggerOf(node, startup);
      if (!trigger) continue;
      next.set(node.id, trigger);
      if (!same) added.push(trigger);
    }
    this.triggers = next;
    // What is known about the device already is a new node's baseline.
    for (const trigger of added) {
      const latest = this.devices.latest(trigger.target.deviceId);
      if (latest) this.judge(trigger, latest.device, latest.observation);
    }
    await this.devices.watch(new Set([...next.values()].map((trigger) => trigger.target.deviceId)));
  }

  private of(deviceId: number): Trigger[] {
    return [...this.triggers.values()].filter((trigger) => trigger.target.deviceId === deviceId);
  }

  private judge(trigger: Trigger, device: WatchedDevice, observation: Observation): void {
    const reading = readingOf(device, trigger.target, observation);
    if (!reading.available) {
      // No value is no change to 0 or off; whatever comes after it was not seen changing.
      trigger.interrupted = true;
      return;
    }
    const live = !trigger.interrupted;
    trigger.interrupted = false;
    const startOnCurrent = trigger.checkCurrent && (trigger.memory !== null || trigger.startup);
    const { memory, start } = judge(trigger.rule, trigger.memory, reading.value, { live, startOnCurrent });
    trigger.memory = memory;
    if (start) this.start(trigger, { ...reading, ...start });
  }

  /** Starts the node's flow, only while the node is still saved the way it was judged. Never awaited. */
  private start(trigger: Trigger, shelly: Record<string, unknown>): void {
    const { id, signature } = trigger;
    if (trigger.full) return;
    if (trigger.runs >= MAX_UNFINISHED_RUNS) {
      trigger.full = true;
      this.context.logger.warn?.(
        `The Shelly trigger node ${id} starts no more flows until half of its ${MAX_UNFINISHED_RUNS} runs end.`,
      );
      return;
    }
    trigger.runs++;
    this.context.flows
      .trigger(
        SHELLY_STATE_CHANGED_NODE_TYPE,
        (config: Config, nodeId) => nodeId === id && JSON.stringify(config) === signature,
        { shelly },
      )
      .catch((error) => this.context.logger.warn?.(`A flow could not be started by a Shelly: ${String(error)}`))
      .finally(() => {
        trigger.runs--;
        if (trigger.runs < MAX_UNFINISHED_RUNS / 2) trigger.full = false;
      });
  }
}
