// One Zigbee2MQTT installation: a subscription to everything below its base topic and what was last heard there.
import type { LoggerService } from '@nestjs/common';
import type { PluginMqttClient, PluginMqttMessage, PluginMqttSubscription } from '@attraccess/plugins-backend-sdk';
import { randomUUID } from 'node:crypto';
import { parseJson, record, text, type Json } from '../z2m/json';
import { readBridgeInfo, readDevices, readGroups } from '../z2m/messages';
import {
  BridgeRequestError,
  type BridgeChange,
  type BridgeConfig,
  type BridgeStatus,
  type Inventory,
  type Join,
} from './model';
import type { Timings } from './timings';

const MAX_UNKNOWN_NAMES = 2_000;
const JOIN_KEPT_MS = 60 * 60 * 1000;

export interface ConnectionHost {
  mqtt: PluginMqttClient;
  logger: LoggerService;
  timings: Timings;
  persist(bridgeId: number, inventory: Inventory): void;
}

const onlineOf = (payload: Buffer): boolean =>
  (text(record(parseJson(payload))?.['state']) ?? payload.toString()) === 'online';

export class BridgeConnection {
  inventory: Inventory | null;
  /** By friendly name, as last heard since Zigbee2MQTT was last reachable. */
  readonly states = new Map<string, Json>();
  readonly availability = new Map<string, boolean>();
  readonly joins = new Map<string, Join>();
  /** When a name last said something by itself, in milliseconds since 1970. */
  readonly heard = new Map<string, number>();
  /** Until when values that arrive are Zigbee2MQTT's cache, not news. */
  settlingUntil = 0;

  /** The network as long as it is open for new devices: since when it was heard to be, and when it closes. */
  private window: { since: number; end: number } | null = null;
  private subscription: PluginMqttSubscription | null = null;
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
  private readonly listeners = new Set<(change: BridgeChange) => void>();

  constructor(
    public config: BridgeConfig,
    private readonly host: ConnectionHost,
    inventory: Inventory | null,
  ) {
    this.inventory = inventory;
  }

  get status(): BridgeStatus {
    if (!this.brokerUp || (!this.subscription && this.failures > 0)) return 'server_unreachable';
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
    this.subscription?.unsubscribe();
    this.subscription = null;
    this.stopWatching?.();
    this.listeners.clear();
  }

  private async subscribe(): Promise<void> {
    const { mqttServerId, baseTopic } = this.config;
    try {
      const subscription = await this.host.mqtt.subscribe(mqttServerId, `${baseTopic}/#`, (message) =>
        this.receive(message),
      );
      if (this.stopped) return subscription.unsubscribe();
      this.subscription = subscription;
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
    this.availability.clear();
    this.heard.clear();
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
    const topic = message.topic.slice(this.config.baseTopic.length + 1);
    if (topic.startsWith('bridge/')) return this.receiveBridge(topic.slice('bridge/'.length), message);
    if (/(^|\/)(set|get)(\/|$)/.test(topic)) return;
    if (topic.endsWith('/availability')) {
      const name = topic.slice(0, -'/availability'.length);
      if (message.payload.length === 0) this.availability.delete(name);
      else this.availability.set(name, onlineOf(message.payload));
      return this.emit({ kind: 'availability', name });
    }
    // An empty message removes what the broker kept, such as under a former name.
    if (message.payload.length === 0) return void this.states.delete(topic);
    const values = record(parseJson(message.payload));
    if (!values || (!this.states.has(topic) && this.states.size >= MAX_UNKNOWN_NAMES)) return;
    const retained = message.retained === true;
    if (!retained && Date.now() >= this.settlingUntil) this.heard.set(topic, Date.now());
    const kept = { ...values };
    delete kept['action'];
    this.states.set(topic, { ...this.states.get(topic), ...kept });
    this.emit({ kind: 'state', name: topic, values, retained });
  }

  private receiveBridge(topic: string, message: PluginMqttMessage): void {
    if (topic === 'state') {
      const online = onlineOf(message.payload);
      if (online && this.bridgeOnline !== true) this.settlingUntil = Date.now() + this.host.timings.settleMs;
      if (!online) this.forget();
      this.bridgeOnline = online;
      return this.statusChanged();
    }
    if (topic.startsWith('request/')) return;
    const payload = parseJson(message.payload);
    if (topic === 'info') {
      const info = readBridgeInfo(payload);
      if (!info) return;
      this.trackWindow(info.permitJoinEnd);
      this.learn({ info });
    } else if (topic === 'devices') {
      const devices = readDevices(payload);
      if (devices) this.learn({ devices });
    } else if (topic === 'groups') {
      const groups = readGroups(payload);
      if (groups) this.learn({ groups });
    } else if (message.retained) {
      return;
    } else if (topic === 'event') {
      this.receiveEvent(record(payload));
    } else if (topic.startsWith('response/')) {
      const response = record(payload);
      if (response) this.emit({ kind: 'response', command: topic.slice('response/'.length), payload: response });
    }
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
    const next: Inventory = { info: null, devices: [], groups: [], ...this.pending, ...this.inventory, ...part };
    this.pending = {};
    if (JSON.stringify(next) === JSON.stringify(this.inventory)) return;
    this.rename(this.inventory, next);
    this.inventory = next;
    this.host.persist(this.config.id, next);
    this.emit({ kind: 'inventory' });
  }

  /** Values heard under a former name belong to the new one. */
  private rename(before: Inventory | null, after: Inventory): void {
    const names = new Map(before?.devices.map((device) => [device.ieee, device.name]));
    for (const { ieee, name } of after.devices) {
      const former = names.get(ieee);
      if (!former || former === name) continue;
      for (const map of [this.states, this.availability] as Map<string, unknown>[]) {
        if (map.has(former) && !map.has(name)) map.set(name, map.get(former));
        map.delete(former);
      }
    }
  }

  private receiveEvent(event: Json | null): void {
    const data = record(event?.['data']);
    const ieee = text(data?.['ieee_address'], 18)?.toLowerCase();
    if (!data || !ieee) return;
    const status: Join['status'] | null =
      event?.['type'] === 'device_joined'
        ? 'joined'
        : event?.['type'] !== 'device_interview'
          ? null
          : data['status'] === 'successful'
            ? 'ready'
            : data['status'] === 'failed'
              ? 'failed'
              : 'interviewing';
    if (!status) return;
    for (const [key, join] of this.joins) if (Date.now() - join.at > JOIN_KEPT_MS) this.joins.delete(key);
    const known = this.joins.get(ieee);
    const again = status === 'joined';
    // Every join counts from now; the interview events that follow belong to it.
    const at = known && !again ? known.at : Date.now();
    const join = { ieee, name: text(data['friendly_name']) ?? ieee, status, at };
    // Zigbee2MQTT does not interview again what it has read or is reading: a plain join does not take that back.
    if (again && known && this.keepsStatus(known)) join.status = known.status;
    this.joins.set(ieee, join);
    this.emit({ kind: 'join', join });
  }

  /** A failed interview and one of a device that was removed since start over. */
  private keepsStatus({ ieee, status }: Join): boolean {
    if (status === 'ready') return this.inventory?.devices.some((device) => device.ieee === ieee) ?? false;
    return status !== 'failed';
  }

  /** Publishes below the base topic. A broker that does not acknowledge in time may still have the message. */
  async publish(topic: string, payload: Json): Promise<void> {
    if (/[+#]/.test(topic)) throw new Error('This name cannot be used in an MQTT topic.');
    try {
      await this.host.mqtt.publish(
        this.config.mqttServerId,
        `${this.config.baseTopic}/${topic}`,
        JSON.stringify(payload),
        { qos: 1 },
      );
    } catch (error) {
      if ((error as Error).name !== 'MqttAcknowledgementTimeoutError') throw error;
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
