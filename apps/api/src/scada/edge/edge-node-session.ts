import type { LoggerService } from '@nestjs/common';
import type { ScadaFeedConnectionState } from '@attraccess/application-models';
import type { IClientOptions, MqttClient } from 'mqtt';
import { BD_SEQ_METRIC, REBIRTH_METRIC } from '../catalogue/scada-catalogue';
import { decodeCommand, encodePayload, type SparkplugMetric } from '../sparkplug/sparkplug-codec';
import {
  deviceCommandFilter,
  deviceTopic,
  nodeTopic,
  type SparkplugAddress,
  type SparkplugDeviceMessage,
} from '../sparkplug/sparkplug-topics';
import {
  emptyDirty,
  isDirty,
  mergeDirty,
  type MetricSet,
  type ScadaDirty,
  type ScadaSnapshot,
  type ScadaSnapshotSource,
} from '../snapshot/scada-snapshot.types';
import { changedMetrics, diffDevice, sameMetricSet } from './device-diff';
import { PrimaryHostState } from './host-state';

export type ScadaMqttConnector = (url: string, options: IClientOptions) => MqttClient;

export interface EdgeNodeSessionStatus {
  state: ScadaFeedConnectionState;
  bdSeq: number;
  lastBirthAt: Date | null;
  publishedDevices: number;
  messagesSent: number;
  lastError: string | null;
}

export interface EdgeNodeSessionOptions {
  address: SparkplugAddress;
  primaryHostId: string | null;
  /** Of this connection: persisted by the caller and raised for each one. */
  bdSeq: number;
  broker: { url: string; options: IClientOptions };
  source: ScadaSnapshotSource;
  connect: ScadaMqttConnector;
  logger: LoggerService;
  /** Changes of this long a window go out together. */
  coalesceMs: number;
  /**
   * After every NBIRTH and DBIRTH, the same values go out once more as NDATA and DDATA, for hosts (WAGO VC Hub) that
   * take only the metric definitions from births. Off by default here; feeds turn it on.
   */
  publishValuesAfterBirth?: boolean;
  /**
   * On a new connection, the values wait this long after the births. WAGO VC Hub drops data that comes too soon after
   * the births of a node that was offline (2 s was not enough in tests, 6 s was); a rebirth on an open connection needs
   * no wait. Changes in the meantime go out after the values, and the session reports `connected` only once the values
   * are out. Feeds use `ScadaTiming.birthValuesDelayMs`.
   */
  birthValuesDelayMs: number;
  /** Rebirth requests within this long after the last rebirth they caused wait for its end. Defaults to 2 s. */
  rebirthMinIntervalMs?: number;
  /** State, birth or error changed. */
  onStatus: () => void;
  /** The connection ended without `stop` being called: the caller opens a new session with a new bdSeq. */
  onClosed: () => void;
}

const SEQ_MODULUS = 256;
/** A stop never waits longer than this for the broker. */
const STOP_TIMEOUT_MS = 2_000;
const REBIRTH_MIN_INTERVAL_MS = 2_000;
/** Ignored commands are logged at most once per this long per session; the next line counts the others. */
const IGNORED_LOG_INTERVAL_MS = 60_000;
const MAX_LOGGED_TEXT = 100;

/** Untrusted text (a topic, a metric name) for a log line: without control characters and at most 100 characters. */
export const forLog = (text: string): string => {
  let out = '';
  for (const char of text) {
    const code = char.codePointAt(0) as number;
    if (code < 0x20 || (code >= 0x7f && code <= 0x9f)) continue;
    if (out.length >= MAX_LOGGED_TEXT) return `${out}…`;
    out += char;
  }
  return out;
};

const bounded = (work: Promise<unknown>, ms: number): Promise<void> =>
  new Promise((resolve) => {
    const timer = setTimeout(resolve, ms);
    const done = () => {
      clearTimeout(timer);
      resolve();
    };
    void work.then(done, done);
  });

/**
 * One MQTT connection of the Sparkplug B edge node, from its Will (the NDEATH) to its end. Births, data and deaths
 * run one after the other, so sequence numbers go out in order and a birth is complete before the first change.
 */
export class EdgeNodeSession {
  private client: MqttClient | null = null;
  private stopped = false;
  private ended = false;
  /** The birth is complete: data messages may go out. */
  private born = false;
  /** An NBIRTH went out on this connection, so its end needs the NDEATH. */
  private announced = false;
  private birthing = false;
  /** A requested rebirth runs its birth; when that birth completes, the minimum interval starts. */
  private rebirthRequested = false;
  /** The running birth has sent its NBIRTH: a rebirth request now needs a birth of its own. */
  private birthAnnounced = false;
  private rebirthAfterBirth = false;
  private rebirthDoneAt: number | null = null;
  private rebirthTimer: NodeJS.Timeout | null = null;
  private ignoredLoggedAt: number | null = null;
  private ignoredNotLogged = 0;
  private seq = 0;
  private queue: Promise<void> = Promise.resolve();
  private node: MetricSet = new Map();
  private readonly devices = new Map<string, MetricSet>();
  private pending = emptyDirty();
  private flushTimer: NodeJS.Timeout | null = null;
  /** A birth of this connection completed: later births send their values without waiting. */
  private bornBefore = false;
  /** Ends the wait before the values after births early, when the session stops. */
  private endValuesWait: (() => void) | null = null;
  private birthQueued = false;
  private readonly host: PrimaryHostState | null;
  private readonly state: EdgeNodeSessionStatus;

  constructor(private readonly options: EdgeNodeSessionOptions) {
    this.host = options.primaryHostId ? new PrimaryHostState(options.primaryHostId) : null;
    this.state = {
      state: 'disconnected',
      bdSeq: options.bdSeq,
      lastBirthAt: null,
      publishedDevices: 0,
      messagesSent: 0,
      lastError: null,
    };
  }

  get status(): EdgeNodeSessionStatus {
    return { ...this.state, publishedDevices: this.devices.size };
  }

  start(): void {
    const { broker, address } = this.options;
    const client = this.options.connect(broker.url, {
      ...broker.options,
      clean: true,
      // Every connection has a Will with a bdSeq of its own, so the client never reconnects by itself.
      reconnectPeriod: 0,
      resubscribe: false,
      will: {
        topic: nodeTopic(address, 'NDEATH'),
        payload: this.deathPayload(),
        qos: 1,
        retain: false,
      },
    });
    this.client = client;
    client.on('connect', () => void this.onConnect().catch((error: Error) => this.failConnect(client, error)));
    client.on('message', (topic: string, payload: Buffer) => this.onMessage(topic, payload));
    client.on('error', (error: Error) => this.fail(error));
    client.on('close', () => this.onClose());
  }

  /** Re-reads what changed shortly and publishes the differences. */
  markDirty(dirty: ScadaDirty): void {
    if (this.stopped) return;
    // Kept while a birth is on its way: it may have read the old state.
    mergeDirty(this.pending, dirty);
    this.scheduleFlush();
  }

  /**
   * NBIRTH and every DBIRTH again, with the same bdSeq. Nothing while the node waits for its host. A request during a
   * birth that has already sent its NBIRTH follows that birth (the host may have missed part of it); an earlier one is
   * covered by it. A request within the minimum interval after the last rebirth waits for its end, together with every
   * other request in it; none is dropped.
   */
  rebirth(): void {
    if (this.stopped) return;
    if (this.birthing) {
      if (this.birthAnnounced) this.rebirthAfterBirth = true;
      return;
    }
    if (!this.born || this.rebirthTimer) return;
    const minInterval = this.options.rebirthMinIntervalMs ?? REBIRTH_MIN_INTERVAL_MS;
    const wait = this.rebirthDoneAt === null ? 0 : this.rebirthDoneAt + minInterval - Date.now();
    if (wait <= 0) {
      this.rebirthRequested = true;
      this.queueBirth();
      return;
    }
    this.rebirthTimer = setTimeout(() => {
      this.rebirthTimer = null;
      this.rebirthDoneAt = null;
      this.rebirth();
    }, wait);
    this.rebirthTimer.unref?.();
  }

  /** Publishes the NDEATH itself (a clean disconnect discards the Will) and disconnects. */
  async stop(): Promise<void> {
    if (this.stopped) return;
    this.stopped = true;
    this.clearTimers();
    const client = this.client;
    this.state.state = 'disconnected';
    if (!client) return;
    // Also during a birth or rebirth: SCADA knows the node from its NBIRTH and would keep its values otherwise.
    if (this.announced && client.connected) {
      await bounded(
        client.publishAsync(nodeTopic(this.options.address, 'NDEATH'), this.deathPayload(), {
          qos: 1,
          retain: false,
        }),
        STOP_TIMEOUT_MS,
      );
    }
    this.born = false;
    await bounded(client.endAsync(false), STOP_TIMEOUT_MS);
    client.end(true);
  }

  private deathPayload(): Buffer {
    // The one payload without a sequence number.
    return encodePayload({
      timestamp: Date.now(),
      metrics: [{ name: BD_SEQ_METRIC, type: 'Int64', value: this.options.bdSeq }],
    });
  }

  private async onConnect(): Promise<void> {
    const client = this.client;
    if (this.stopped || !client) return;
    const { address } = this.options;
    await client.subscribeAsync([nodeTopic(address, 'NCMD'), deviceCommandFilter(address)], { qos: 1 });
    if (!this.host) {
      this.queueBirth();
      return;
    }
    this.setState('waiting_for_host');
    await client.subscribeAsync(this.host.topics, { qos: 1 });
  }

  private onMessage(topic: string, payload: Buffer): void {
    if (this.stopped) return;
    const online = this.host?.read(topic, payload) ?? null;
    if (online !== null) {
      this.onHostState(online);
      return;
    }
    const { address } = this.options;
    if (topic === nodeTopic(address, 'NCMD')) {
      this.onNodeCommand(payload);
    } else if (topic.startsWith(deviceCommandFilter(address).slice(0, -1))) {
      this.logIgnored('log', `Ignored a device command on ${forLog(topic)}: the SCADA feed is read-only`);
    }
  }

  /** Commands come from anyone who may publish on the broker: at most one line per interval, without their text. */
  private logIgnored(level: 'log' | 'warn', message: string): void {
    const now = Date.now();
    if (this.ignoredLoggedAt !== null && now - this.ignoredLoggedAt < IGNORED_LOG_INTERVAL_MS) {
      this.ignoredNotLogged += 1;
      return;
    }
    const notLogged = this.ignoredNotLogged;
    this.ignoredLoggedAt = now;
    this.ignoredNotLogged = 0;
    const suffix = notLogged ? ` (and ${notLogged} more ignored command messages since the last line)` : '';
    this.options.logger[level](`${message}${suffix}`);
  }

  private onHostState(online: boolean): void {
    if (online) {
      if (!this.born && !this.birthing) this.queueBirth();
      return;
    }
    if (!this.announced && !this.birthing && !this.birthQueued) return;
    this.options.logger.log('The primary host went offline: ending the session until it returns');
    // The next session connects with a new bdSeq and waits for the host.
    void this.stop().then(() => this.options.onClosed());
  }

  private onNodeCommand(payload: Buffer): void {
    let commands: ReturnType<typeof decodeCommand>;
    try {
      commands = decodeCommand(payload);
    } catch (error) {
      this.logIgnored('warn', `Ignored an unreadable node command: ${forLog((error as Error).message)}`);
      return;
    }
    const ignored = commands.filter((command) => command.name !== REBIRTH_METRIC || command.booleanValue !== true);
    if (ignored.length < commands.length) this.rebirth();
    if (ignored.length === 0) return;
    const which = ignored.length === 1 ? 'the node command' : `${ignored.length} node commands, the first`;
    this.logIgnored('log', `Ignored ${which} "${forLog(ignored[0].name)}": only ${REBIRTH_METRIC} = true is handled`);
  }

  private enqueue(task: () => Promise<void>): void {
    this.queue = this.queue.then(async () => {
      if (this.stopped) return;
      try {
        await task();
      } catch (error) {
        this.fail(error as Error);
      }
    });
  }

  private queueBirth(): void {
    if (this.birthQueued) return;
    this.birthQueued = true;
    this.enqueue(async () => {
      this.birthQueued = false;
      await this.birth();
    });
  }

  private async birth(): Promise<void> {
    this.born = false;
    this.birthing = true;
    const requested = this.rebirthRequested;
    this.rebirthRequested = false;
    this.rebirthAfterBirth = false;
    this.birthAnnounced = false;
    try {
      await this.publishBirth();
    } finally {
      this.birthing = false;
    }
    if (this.born && requested) this.rebirthDoneAt = Date.now();
    if (this.born && this.rebirthAfterBirth) {
      this.rebirthAfterBirth = false;
      this.rebirth();
    }
  }

  private async publishBirth(): Promise<void> {
    // The full read covers everything marked until now; later marks stay for the next flush.
    this.pending = emptyDirty();
    let snapshot: ScadaSnapshot;
    try {
      snapshot = await this.options.source.full();
    } catch (error) {
      // Without its birth the node is not there: a new session tries again.
      this.fail(error as Error);
      this.client?.end(true);
      return;
    }
    if (this.stopped) return;
    this.node = snapshot.node;
    this.devices.clear();
    this.seq = 0;
    const nbirth = this.send(nodeTopic(this.options.address, 'NBIRTH'), [
      { name: BD_SEQ_METRIC, type: 'Int64', value: this.options.bdSeq },
      ...snapshot.node.values(),
    ]);
    // From here on every end of the session needs the NDEATH, even before the birth is complete.
    if (nbirth) this.announced = this.birthAnnounced = true;
    await nbirth;
    for (const [deviceId, metrics] of snapshot.devices) {
      if (metrics) await this.publishDevice('DBIRTH', deviceId, [...metrics.values()], metrics);
    }
    await this.publishBirthValues(snapshot);
    if (this.stopped) return;
    this.born = true;
    this.bornBefore = true;
    this.state.lastBirthAt = new Date();
    this.state.lastError = null;
    this.setState('connected');
    this.scheduleFlush();
  }

  private waitBeforeValues(): Promise<void> {
    const ms = this.options.birthValuesDelayMs;
    if (ms <= 0 || this.stopped) return Promise.resolve();
    return new Promise((resolve) => {
      const timer = setTimeout(() => this.endValuesWait?.(), ms);
      timer.unref?.();
      this.endValuesWait = () => {
        clearTimeout(timer);
        this.endValuesWait = null;
        resolve();
      };
    });
  }

  /**
   * While switched on, the values of the births just sent, as data: node metrics without bdSeq, then each device in
   * birth order. The first birth of a connection waits before them.
   */
  private async publishBirthValues(snapshot: ScadaSnapshot): Promise<void> {
    if (!this.options.publishValuesAfterBirth) return;
    if (!this.bornBefore) await this.waitBeforeValues();
    if (this.stopped) return;
    if (snapshot.node.size) await this.publish(nodeTopic(this.options.address, 'NDATA'), [...snapshot.node.values()]);
    for (const [deviceId, metrics] of snapshot.devices) {
      if (metrics) await this.publishDeviceValues(deviceId, [...metrics.values()]);
    }
  }

  /** A device's values right after its DBIRTH, while switched on. Sends nothing once the session stopped. */
  private async publishDeviceValues(deviceId: string, metrics: SparkplugMetric[]): Promise<void> {
    if (!this.options.publishValuesAfterBirth || !metrics.length) return;
    await this.publish(deviceTopic(this.options.address, 'DDATA', deviceId), metrics);
  }

  private scheduleFlush(): void {
    if (this.flushTimer || !this.born || this.stopped || !isDirty(this.pending)) return;
    this.flushTimer = setTimeout(() => {
      this.flushTimer = null;
      this.enqueue(() => this.flush());
    }, this.options.coalesceMs);
  }

  private async flush(): Promise<void> {
    if (!this.born || !isDirty(this.pending)) return;
    const dirty = this.pending;
    this.pending = emptyDirty();
    let snapshot: ScadaSnapshot;
    try {
      snapshot = await this.options.source.partial(dirty);
    } catch (error) {
      // The next change or the periodic reconcile reads it again.
      mergeDirty(this.pending, dirty);
      this.options.logger.warn(`Could not read the current state: ${(error as Error).message}`);
      this.state.lastError = (error as Error).message;
      this.options.onStatus();
      return;
    }
    await this.publishNode(snapshot.node);
    if (this.born) await this.publishDevices(snapshot);
    this.scheduleFlush();
  }

  private async publishNode(next: MetricSet): Promise<void> {
    if (!sameMetricSet(this.node, next)) {
      await this.birth();
      return;
    }
    const changed = changedMetrics(this.node, next);
    this.node = next;
    if (changed.length) await this.publish(nodeTopic(this.options.address, 'NDATA'), changed);
  }

  private async publishDevices(snapshot: ScadaSnapshot): Promise<void> {
    for (const deviceId of this.devices.keys()) {
      const gone = snapshot.completePrefixes.some((prefix) => deviceId.startsWith(prefix));
      if (gone && !snapshot.devices.has(deviceId)) snapshot.devices.set(deviceId, null);
    }
    for (const [deviceId, next] of snapshot.devices) {
      if (this.stopped) return;
      const change = diffDevice(this.devices.get(deviceId), next);
      if (change.kind === 'none') continue;
      if (change.kind === 'death' || change.kind === 'rebirth') await this.publishDevice('DDEATH', deviceId, []);
      if (change.kind === 'birth' || change.kind === 'rebirth') {
        await this.publishDevice('DBIRTH', deviceId, change.metrics, next as MetricSet);
        await this.publishDeviceValues(deviceId, change.metrics);
      } else if (change.kind === 'data') {
        await this.publishDevice('DDATA', deviceId, change.metrics, next as MetricSet);
      }
    }
  }

  private async publishDevice(
    type: SparkplugDeviceMessage,
    deviceId: string,
    metrics: SparkplugMetric[],
    state?: MetricSet,
  ): Promise<void> {
    if (state) this.devices.set(deviceId, state);
    else this.devices.delete(deviceId);
    await this.publish(deviceTopic(this.options.address, type, deviceId), metrics);
  }

  private async publish(topic: string, metrics: SparkplugMetric[]): Promise<void> {
    await this.send(topic, metrics);
  }

  /**
   * QoS 0, not retained. NBIRTH is sequence number 0; every message after it counts up, wrapping after 255. Null when
   * nothing was handed to the client (stopped or not connected).
   */
  private send(topic: string, metrics: SparkplugMetric[]): Promise<void> | null {
    const client = this.client;
    if (this.stopped || !client?.connected) return null;
    const seq = this.seq;
    this.seq = (this.seq + 1) % SEQ_MODULUS;
    return client
      .publishAsync(topic, encodePayload({ timestamp: Date.now(), metrics, seq }), { qos: 0, retain: false })
      .then(() => {
        this.state.messagesSent += 1;
      });
  }

  private setState(state: ScadaFeedConnectionState): void {
    this.state.state = state;
    this.options.onStatus();
  }

  private fail(error: Error): void {
    if (this.stopped) return;
    this.options.logger.warn(`SCADA feed connection: ${error.message}`);
    this.state.lastError = error.message;
    this.options.onStatus();
  }

  /**
   * The broker refused a subscription (or the connection broke while subscribing): without its commands the node can
   * neither birth nor answer a rebirth, so the connection ends and the caller connects again. The error stays.
   */
  private failConnect(client: MqttClient, error: Error): void {
    this.fail(error);
    if (!this.stopped) client.end(true);
  }

  private clearTimers(): void {
    if (this.flushTimer) clearTimeout(this.flushTimer);
    if (this.rebirthTimer) clearTimeout(this.rebirthTimer);
    this.endValuesWait?.();
    this.flushTimer = null;
    this.rebirthTimer = null;
  }

  private onClose(): void {
    if (this.stopped || this.ended) return;
    this.ended = true;
    this.stopped = true;
    this.born = false;
    this.announced = false;
    this.clearTimers();
    this.devices.clear();
    this.state.state = 'disconnected';
    // mqtt.js closes without an error for some refusals, such as a password without a username.
    if (!this.state.lastError) {
      this.state.lastError = 'The connection to the broker closed without an error message';
      this.options.logger.warn(`SCADA feed connection: ${this.state.lastError}`);
    }
    this.client?.end(true);
    this.options.onStatus();
    this.options.onClosed();
  }
}
