import { createServer, connect as openSocket, type Server, type Socket } from 'node:net';
import { connectAsync, type MqttClient } from 'mqtt';

/** The Eclipse Tahu reference implementation: the compliance test decodes with it, not with Attraccess' own codec. */
const tahu = require('sparkplug-payload').get('spBv1.0');

export interface DecodedMetric {
  name: string;
  type: string;
  value: unknown;
  /** UTC milliseconds, null when the metric carries none. */
  timestamp: number | null;
}

export interface Received {
  topic: string;
  type: string;
  device: string | null;
  seq: number | null;
  /** The payload's UTC milliseconds, null when it carries none. */
  timestamp: number | null;
  /** When the host received it (Date.now()). */
  receivedAt: number;
  metrics: Map<string, DecodedMetric>;
  raw: Buffer;
  qos: number;
  retain: boolean;
}

const plain = (value: unknown): unknown =>
  value && typeof value === 'object' && 'toNumber' in value ? (value as { toNumber(): number }).toNumber() : value;

// protobufjs leaves an absent field at its prototype default: ask whether the message itself carries it.
const present = (message: object, field: string): boolean => Object.prototype.hasOwnProperty.call(message, field);
const optionalNumber = (message: object, field: string): number | null =>
  present(message, field) ? Number(plain((message as Record<string, unknown>)[field])) : null;

export function decode(topic: string, raw: Buffer, qos = 0, retain = false): Received {
  const [, , type, , device] = topic.split('/');
  const payload = tahu.decodePayload(raw) as {
    seq?: unknown;
    timestamp?: unknown;
    metrics?: { name: string; type: string; value: unknown; timestamp?: unknown }[];
  };
  return {
    topic,
    type,
    device: device ?? null,
    seq: optionalNumber(payload, 'seq'),
    timestamp: optionalNumber(payload, 'timestamp'),
    receivedAt: Date.now(),
    metrics: new Map(
      (payload.metrics ?? []).map((metric) => [
        metric.name,
        {
          name: metric.name,
          type: metric.type,
          value: plain(metric.value),
          timestamp: optionalNumber(metric, 'timestamp'),
        },
      ]),
    ),
    raw,
    qos,
    retain,
  };
}

export const rebirthCommand = (): Buffer =>
  Buffer.from(
    tahu.encodePayload({
      timestamp: Date.now(),
      metrics: [{ name: 'Node Control/Rebirth', type: 'Boolean', value: true }],
    }),
  );

/** A Sparkplug host application watching one group. */
export class ScadaHost {
  readonly messages: Received[] = [];
  private cursor = 0;
  /** Read out of order: `next`, `all` and `unread` pass over them. */
  private readonly taken = new Set<Received>();

  private constructor(readonly client: MqttClient) {}

  static async connect(url: string, groupId: string): Promise<ScadaHost> {
    const client = await connectAsync(url);
    const host = new ScadaHost(client);
    client.on('message', (topic, raw, packet) => host.messages.push(decode(topic, raw, packet.qos, packet.retain)));
    await client.subscribeAsync(`spBv1.0/${groupId}/#`, { qos: 1 });
    return host;
  }

  /** Forgets what arrived so far: the next `next` looks only at newer messages. */
  skip(): void {
    this.cursor = this.messages.length;
  }

  get unread(): Received[] {
    return this.messages.slice(this.cursor).filter((message) => !this.taken.has(message));
  }

  /** Marks messages as read wherever they are, without moving the cursor. */
  take(messages: Received[]): void {
    for (const message of messages) this.taken.add(message);
  }

  async next(type: string, device: string | null = null, timeoutMs = 10_000): Promise<Received> {
    const deadline = Date.now() + timeoutMs;
    for (;;) {
      const index = this.messages.findIndex(
        (message, i) =>
          i >= this.cursor && !this.taken.has(message) && message.type === type && message.device === device,
      );
      if (index >= 0) {
        this.cursor = index + 1;
        return this.messages[index];
      }
      if (Date.now() > deadline) {
        throw new Error(
          `No ${type} ${device ?? ''} within ${timeoutMs} ms; got ${this.unread.map((m) => `${m.type} ${m.device}`)}`,
        );
      }
      await sleep(20);
    }
  }

  /**
   * The first unread message of each `[type, device]`, in whatever order they arrive; the cursor then moves past the
   * last of them.
   */
  async all(wanted: [type: string, device: string | null][], timeoutMs = 10_000): Promise<Received[]> {
    const start = this.cursor;
    const find = ([type, device]: [string, string | null]) =>
      this.messages.findIndex(
        (message, i) => i >= start && !this.taken.has(message) && message.type === type && message.device === device,
      );
    await eventually(
      () => wanted.every((entry) => find(entry) >= 0),
      `${wanted.map((entry) => entry.join(' ')).join(', ')}; got ${this.unread.map((m) => `${m.type} ${m.device}`)}`,
      timeoutMs,
    );
    const indexes = wanted.map(find);
    this.cursor = Math.max(this.cursor, ...indexes.map((index) => index + 1));
    return indexes.map((index) => this.messages[index]);
  }

  close(): Promise<void> {
    return this.client.endAsync(true);
  }
}

export const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

export async function eventually(condition: () => boolean | Promise<boolean>, what: string, ms = 10_000) {
  const deadline = Date.now() + ms;
  while (!(await condition())) {
    if (Date.now() > deadline) throw new Error(`Timed out waiting for ${what}`);
    await sleep(25);
  }
}

/** Sits between an edge node and the broker, so a test can cut the network without a clean disconnect. */
export class CuttableProxy {
  private constructor(
    private readonly server: Server,
    readonly port: number,
    private readonly sockets: Set<Socket>,
  ) {}

  static async start(targetHost: string, targetPort: number): Promise<CuttableProxy> {
    const sockets = new Set<Socket>();
    const server = createServer((incoming) => {
      const outgoing = openSocket(targetPort, targetHost);
      for (const socket of [incoming, outgoing]) {
        sockets.add(socket);
        socket.on('error', () => undefined);
        socket.on('close', () => sockets.delete(socket));
      }
      incoming.pipe(outgoing).pipe(incoming);
    });
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
    return new CuttableProxy(server, (server.address() as { port: number }).port, sockets);
  }

  /** Both sides of every connection die at once: the broker publishes the client's Will. */
  cut(): void {
    this.sockets.forEach((socket) => socket.destroy());
  }

  async close(): Promise<void> {
    this.cut();
    await new Promise((resolve) => this.server.close(resolve));
  }
}
