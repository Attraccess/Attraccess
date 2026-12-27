// One Zigbee2MQTT installation: its subscriptions below the base topic and what was last heard there.
import type { LoggerService } from '@nestjs/common';
import {
  mayHaveBeenSent,
  type PluginMqttClient,
  type PluginMqttMessage,
  type PluginMqttSubscription,
} from '@attraccess/plugins-backend-sdk';
import { createHash, randomUUID } from 'node:crypto';
import { parseJson, record, text, type Json } from '../z2m/json';
import { readBridgeInfo, readDevices, readGroups } from '../z2m/messages';
import { isPublishable } from '../z2m/topics';
import { entryOf, listsName, mergeInventory } from './inventory';
import { Joins } from './joins';
import { BridgeRequestError, type BridgeChange, type BridgeConfig, type BridgeStatus, type Inventory } from './model';
import type { Timings } from './timings';

/** Everything below is filled by whoever may publish at the server, so nothing grows without an end. */
export const MAX_NAMES = 2_000;
export const MAX_PROPERTIES = 500;

/**
 * Asked for by their exact topics besides everything below the base topic: some servers, such as RabbitMQ, replay kept
 * messages only to a subscription without wildcards. The host hands every message to all subscriptions that match, so
 * the one for everything hears these too and is the only one that listens.
 */
const KEPT_TOPICS = ['bridge/state', 'bridge/info', 'bridge/devices', 'bridge/groups'];

interface ConnectionHost {
  mqtt: PluginMqttClient;
  logger: LoggerService;
  timings: Timings;
  persist(config: BridgeConfig, inventory: Inventory): void;
}

const onlineOf = (payload: Buffer): boolean =>
  (text(record(parseJson(payload))?.['state']) ?? payload.toString()) === 'online';

export class BridgeConnection {
  inventory: Inventory | null;
  /** By friendly name, as last heard since Zigbee2MQTT was last reachable. */
  readonly states = new Map<string, Json>();
  /**
   * Since when each of their values is as it is; null when nobody knows, as for the first one that is heard. Every report repeats all values Zigbee2MQTT
   * has cached, so one that is the same again may still be from before the device was away.
   */
  readonly reported = new Map<string, Map<string, number | null>>();
  readonly availability = new Map<string, boolean>();
  readonly joins = new Joins();
  /** When a name last said something by itself, in milliseconds since 1970. */
  readonly heard = new Map<string, number>();
  /** Until when values that arrive are Zigbee2MQTT's cache, not news. */
  settlingUntil = 0;

  /** The network as long as it is open for new devices: since when it was heard to be, and when it closes. */
  private window: { since: number; end: number } | null = null;
  private subscriptions: PluginMqttSubscription[] = [];
  private stopWatching: (() => void) | null = null;
  private brokerUp = true;
  private bridgeOnline: boolean | null = null;
  private quiet = false;
  private stopped = false;
  private failures = 0;
  private retry: NodeJS.Timeout | null = null;
  private quietTimer: NodeJS.Timeout | null = null;
  private lastStatus: BridgeStatus = 'connecting';
  private pending: Partial<Inventory> = {};
  /** What the messages about the inventory last were, so that one that is repeated is not read again. */
  private readonly digests = new Map<string, string>();
  private readonly listeners = new Set<(change: BridgeChange) => void>();

  constructor(
    public config: BridgeConfig,
    private readonly host: ConnectionHost,
    inventory: Inventory | null,
  ) {
    this.inventory = inventory;
  }

  get status(): BridgeStatus {
    if (!this.brokerUp || (!this.subscriptions.length && this.failures > 0)) return 'server_unreachable';
    if (this.bridgeOnline !== null) return this.bridgeOnline ? 'online' : 'offline';
    return this.quiet ? 'no_answer' : 'connecting';
  }

  get online(): boolean {
    return this.status === 'online';
  }

  /** When the running pairing window was opened, as far as this instance heard; null while the network is closed. */
  get windowOpenedAt(): number | null {
    return this.window && this.window.end > Date.now() ? this.window.since : null;
  }

  on(listener: (change: BridgeChange) => void): () => void {
    this.listeners.add(listener);
    return () => void this.listeners.delete(listener);
  }

  start(): void {
    this.stopWatching =
      this.host.mqtt.onConnection?.(this.config.mqttServerId, (connected) => this.brokerChanged(connected)) ?? null;
    void this.subscribe();
  }

  stop(): void {
    this.stopped = true;
    for (const timer of [this.retry, this.quietTimer]) if (timer) clearTimeout(timer);
    this.release(this.subscriptions);
    this.subscriptions = [];
    this.stopWatching?.();
    this.listeners.clear();
  }

  private release(subscriptions: PluginMqttSubscription[]): void {
    for (const subscription of subscriptions) subscription.unsubscribe();
  }

  /** All or none of them. */
  private async subscribeAll(): Promise<PluginMqttSubscription[]> {
    const { mqttServerId, baseTopic } = this.config;
    const results = await Promise.allSettled([
      this.host.mqtt.subscribe(mqttServerId, `${baseTopic}/#`, (message) => this.receive(message)),
      ...KEPT_TOPICS.map((topic) => this.host.mqtt.subscribe(mqttServerId, `${baseTopic}/${topic}`, () => undefined)),
    ]);
    const accepted = results.flatMap((result) => (result.status === 'fulfilled' ? result.value : []));
    const refused = results.find((result) => result.status === 'rejected');
    if (!refused) return accepted;
    this.release(accepted);
    throw refused.reason;
  }

  private async subscribe(): Promise<void> {
    const { baseTopic } = this.config;
    try {
      const subscriptions = await this.subscribeAll();
      if (this.stopped) return this.release(subscriptions);
      this.subscriptions = subscriptions;
      this.failures = 0;
      this.brokerUp = true;
      this.awaitAnswer();
    } catch (error) {
      if (this.stopped) return;
      this.failures += 1;
      this.host.logger.warn?.(`Zigbee2MQTT at "${baseTopic}": the MQTT server cannot be used: ${String(error)}`);
      const delay = this.host.timings.retryMs * Math.min(10, 2 ** (this.failures - 1));
      this.retry = setTimeout(() => void this.subscribe(), delay);
      this.retry.unref?.();
    }
    this.statusChanged();
  }

  private awaitAnswer(): void {
    if (this.quietTimer) clearTimeout(this.quietTimer);
    this.quiet = false;
    this.quietTimer = setTimeout(() => {
      this.quiet = true;
      this.statusChanged();
    }, this.host.timings.answerMs);
    this.quietTimer.unref?.();
  }

  private brokerChanged(connected: boolean): void {
    if (connected === this.brokerUp) return;
    this.brokerUp = connected;
    // What was heard before is no longer current; the broker replays what it keeps.
    this.bridgeOnline = null;
    this.forget();
    if (connected) this.awaitAnswer();
    this.statusChanged();
  }

  private forget(): void {
    this.states.clear();
    this.reported.clear();
    this.availability.clear();
  }

  private statusChanged(): void {
    const status = this.status;
    if (status === this.lastStatus) return;
    this.lastStatus = status;
    this.emit({ kind: 'link' });
  }

  private emit(change: BridgeChange): void {
    for (const listener of [...this.listeners]) {
      try {
        listener(change);
      } catch (error) {
        this.host.logger.error(`Zigbee2MQTT: a listener failed: ${String(error)}`);
      }
    }
  }

  /** Synchronous and fast: a large installation replays hundreds of messages at once. */
  private receive(message: PluginMqttMessage): void {
    if (this.stopped) return;
    const topic = message.topic.slice(this.config.baseTopic.length + 1);
    if (topic.startsWith('bridge/')) return this.receiveBridge(topic.slice('bridge/'.length), message);
    if (/(^|\/)(set|get)(\/|$)/.test(topic)) return;
    if (topic.endsWith('/availability'))
      return this.receiveAvailability(topic.slice(0, -'/availability'.length), message);
    // An empty message removes what the broker kept, such as under a former name.
    if (message.payload.length === 0) {
      this.states.delete(topic);
      this.reported.delete(topic);
      return;
    }
    const values = record(parseJson(message.payload));
    if (!values || !this.hasRoom(this.states, topic)) return;
    const retained = message.retained === true;
    const isNews = !retained && Date.now() >= this.settlingUntil;
    if (isNews && this.hasRoom(this.heard, topic)) {
      this.heard.set(topic, Date.now());
    }
    const before = this.states.get(topic);
    const kept: Json = { ...before, ...values };
    delete kept['action'];
    for (const key of Object.keys(kept).slice(MAX_PROPERTIES)) delete kept[key];
    this.states.set(topic, kept);
    const since = this.reported.get(topic);
    const isSame = (key: string) => JSON.stringify(before?.[key]) === JSON.stringify(kept[key]);
    const isFirst = (key: string) => before?.[key] === undefined;
    const now = isNews ? Date.now() : null;
    this.reported.set(
      topic,
      new Map(
        Object.keys(kept).map((key) => [key, isFirst(key) ? null : isSame(key) ? (since?.get(key) ?? null) : now]),
      ),
    );
    this.emit({ kind: 'state', name: topic, values, retained });
  }

  /** What Zigbee2MQTT lists always has room; other names, such as of a device that is about to be listed, up to a limit. */
  private hasRoom(names: ReadonlyMap<string, unknown>, name: string): boolean {
    return names.has(name) || names.size < MAX_NAMES || listsName(this.inventory, name);
  }

  private receiveAvailability(name: string, { payload }: PluginMqttMessage): void {
    if (!isPublishable(name)) return;
    if (payload.length === 0) this.availability.delete(name);
    else if (this.hasRoom(this.availability, name)) this.availability.set(name, onlineOf(payload));
    this.emit({ kind: 'availability', name });
  }

  private receiveBridge(topic: string, message: PluginMqttMessage): void {
    if (topic === 'state') {
      const online = onlineOf(message.payload);
      if (online && this.bridgeOnline !== true) this.settlingUntil = Date.now() + this.host.timings.settleMs;
      if (!online) this.forget();
      this.bridgeOnline = online;
      return this.statusChanged();
    }
    if (topic === 'info' || topic === 'devices' || topic === 'groups') return this.receiveInventory(topic, message);
    // Kept requests, answers and events are of another time.
    if (message.retained) return;
    const payload = record(parseJson(message.payload));
    if (!payload) return;
    if (topic === 'event') {
      const join = this.joins.receive(payload, (ieee) => entryOf(this.inventory, ieee) !== undefined);
      if (join) this.emit({ kind: 'join', join });
      return;
    }
    const [, kind, command] = /^(request|response)\/(.+)$/.exec(topic) ?? [];
    if (command) this.emit({ kind: kind as 'request' | 'response', command, payload });
  }

  private receiveInventory(topic: 'info' | 'devices' | 'groups', { payload }: PluginMqttMessage): void {
    // Reading a large list takes far longer than this, and every reconnect repeats it.
    const digest = createHash('sha256').update(payload).digest('base64');
    if (this.digests.get(topic) === digest) return;
    const value = parseJson(payload);
    if (topic === 'info') {
      const info = readBridgeInfo(value);
      if (!info) return;
      this.trackWindow(info.permitJoinEnd);
      this.learn({ info });
    } else if (topic === 'devices') {
      const devices = readDevices(value);
      if (!devices) return;
      this.learn({ devices });
    } else {
      const groups = readGroups(value);
      if (!groups) return;
      this.learn({ groups });
    }
    this.digests.set(topic, digest);
  }

  /** A window that is extended keeps its start. */
  private trackWindow(end: number | null): void {
    const now = Date.now();
    this.window = end && end > now ? { since: this.windowOpenedAt ?? now, end } : null;
  }

  /** The inventory exists once the devices were listed; what came before them waits for that. */
  private learn(part: Partial<Inventory>): void {
    if (!this.inventory && !part.devices) {
      this.pending = { ...this.pending, ...part };
      return;
    }
    const next = mergeInventory(this.inventory, { ...this.pending, ...part });
    this.pending = {};
    if (next === this.inventory) return;
    this.rename(this.inventory, next);
    this.inventory = next;
    this.host.persist(this.config, next);
    this.emit({ kind: 'inventory' });
  }

  /** Values heard under a former name belong to the new one. */
  private rename(before: Inventory | null, after: Inventory): void {
    const names = new Map(before?.devices.map((device) => [device.ieee, device.name]));
    for (const { ieee, name } of after.devices) {
      const former = names.get(ieee);
      if (!former || former === name) continue;
      for (const map of [this.states, this.reported, this.availability, this.heard] as Map<string, unknown>[]) {
        if (map.has(former) && !map.has(name)) map.set(name, map.get(former));
        map.delete(former);
      }
    }
  }

  /**
   * Publishes below the base topic. QoS 0: a message of QoS 1 that was not acknowledged is sent again when the server is
   * back, so that a toggle could run twice, or a command long after it was reported as failed. A server that does not
   * acknowledge in time may still have the message.
   */
  async publish(topic: string, payload: Json): Promise<void> {
    if (/[+#]/.test(topic)) throw new Error('This name cannot be used in an MQTT topic.');
    try {
      await this.host.mqtt.publish(
        this.config.mqttServerId,
        `${this.config.baseTopic}/${topic}`,
        JSON.stringify(payload),
        { qos: 0 },
      );
    } catch (error) {
      if (!mayHaveBeenSent(error)) throw error;
    }
  }

  /** `bridge/request/<command>` and its answer, told apart by the transaction. */
  async request(command: string, payload: Json, timeoutMs = this.host.timings.requestMs): Promise<Json> {
    if (!this.online) throw new BridgeRequestError('Zigbee2MQTT cannot be reached.', 'offline');
    const transaction = `attraccess-${randomUUID()}`;
    let stop = (): void => undefined;
    const answer = new Promise<Json>((resolve, reject) => {
      const timer = setTimeout(
        () => reject(new BridgeRequestError('Zigbee2MQTT did not answer in time.', 'timeout')),
        timeoutMs,
      );
      const off = this.on((change) => {
        if (change.kind !== 'response' || change.payload['transaction'] !== transaction) return;
        if (change.payload['status'] === 'ok') resolve(record(change.payload['data']) ?? {});
        else reject(new BridgeRequestError(text(change.payload['error']) ?? 'Zigbee2MQTT refused it.', 'refused'));
      });
      stop = () => {
        clearTimeout(timer);
        off();
      };
    });
    try {
      const [data] = await Promise.all([
        answer,
        this.publish(`bridge/request/${command}`, { ...payload, transaction }),
      ]);
      return data;
    } finally {
      stop();
    }
  }
}
