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
  /** State, birth or error changed. */
  onStatus: () => void;
  /** The connection ended without `stop` being called: the caller opens a new session with a new bdSeq. */
  onClosed: () => void;
}

const SEQ_MODULUS = 256;
/** A stop never waits longer than this for the broker. */
const STOP_TIMEOUT_MS = 2_000;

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
  private born = false;
  private seq = 0;
  private queue: Promise<void> = Promise.resolve();
  private node: MetricSet = new Map();
  private readonly devices = new Map<string, MetricSet>();
  private pending = emptyDirty();
  private flushTimer: NodeJS.Timeout | null = null;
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
    client.on('connect', () => void this.onConnect().catch((error: Error) => this.fail(error)));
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

  /** NBIRTH and every DBIRTH again, with the same bdSeq. Nothing while the node waits for its host. */
  rebirth(): void {
    if (this.born) this.queueBirth();
  }

  /** Publishes the NDEATH itself (a clean disconnect discards the Will) and disconnects. */
  async stop(): Promise<void> {
    if (this.stopped) return;
    this.stopped = true;
    if (this.flushTimer) clearTimeout(this.flushTimer);
    this.flushTimer = null;
    const client = this.client;
    this.state.state = 'disconnected';
    if (!client) return;
    if (this.born && client.connected) {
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
    const { address, logger } = this.options;
    if (topic === nodeTopic(address, 'NCMD')) {
      this.onNodeCommand(payload);
    } else if (topic.startsWith(deviceCommandFilter(address).slice(0, -1))) {
      logger.log(`Ignored a device command on ${topic}: the SCADA feed is read-only`);
    }
  }

  private onHostState(online: boolean): void {
    if (online) {
      if (!this.born) this.queueBirth();
      return;
    }
    if (!this.born) return;
    this.options.logger.log('The primary host went offline: ending the session until it returns');
    // The next session connects with a new bdSeq and waits for the host.
    void this.stop().then(() => this.options.onClosed());
  }

  private onNodeCommand(payload: Buffer): void {
    let commands: ReturnType<typeof decodeCommand>;
    try {
      commands = decodeCommand(payload);
    } catch (error) {
      this.options.logger.warn(`Ignored an unreadable node command: ${(error as Error).message}`);
      return;
    }
    for (const command of commands) {
      if (command.name === REBIRTH_METRIC && command.booleanValue === true) this.rebirth();
      else
        this.options.logger.log(`Ignored the node command "${command.name}": only ${REBIRTH_METRIC} = true is handled`);
    }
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
    await this.publish(nodeTopic(this.options.address, 'NBIRTH'), [
      { name: BD_SEQ_METRIC, type: 'Int64', value: this.options.bdSeq },
      ...snapshot.node.values(),
    ]);
    for (const [deviceId, metrics] of snapshot.devices) {
      if (metrics) await this.publishDevice('DBIRTH', deviceId, [...metrics.values()], metrics);
    }
    if (this.stopped) return;
    this.born = true;
    this.state.lastBirthAt = new Date();
    this.state.lastError = null;
    this.setState('connected');
    this.scheduleFlush();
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

  /** QoS 0, not retained. NBIRTH is sequence number 0; every message after it counts up, wrapping after 255. */
  private async publish(topic: string, metrics: SparkplugMetric[]): Promise<void> {
    const client = this.client;
    if (this.stopped || !client?.connected) return;
    const seq = this.seq;
    this.seq = (this.seq + 1) % SEQ_MODULUS;
    await client.publishAsync(topic, encodePayload({ timestamp: Date.now(), metrics, seq }), {
      qos: 0,
      retain: false,
    });
    this.state.messagesSent += 1;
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

  private onClose(): void {
    if (this.stopped || this.ended) return;
    this.ended = true;
    this.stopped = true;
    this.born = false;
    if (this.flushTimer) clearTimeout(this.flushTimer);
    this.flushTimer = null;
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
