// A Shelly on the loopback interface for tests: the Gen2+ RPC channel (`ws://…/rpc`) with its digest challenge and the
// status reads over HTTP. `fetchVia` sends the plugin's requests for a device address to it, since the plugin itself
// refuses loopback addresses.
import { createServer, type IncomingMessage, type Server, type ServerResponse } from 'node:http';
import type { AddressInfo, Socket } from 'node:net';
import { WebSocketServer, type WebSocket } from 'ws';
import { sha256 } from '../communication/http-client';

type Fields = Record<string, unknown>;

export class FakeShelly {
  status: Fields = {};
  password: string | null = null;
  /** Answers no request at all, like a device that hangs. */
  silent = false;
  /** Accepts the RPC connection but fails every request on it. */
  answersError = false;
  /** A change it reports right after the next reply, both in one network packet. */
  changeAfterReply: Fields | null = null;
  mac = 'A8032ABE5434';
  model = 'FAKE';
  firmware = '1.7.0';
  /** Does what it is asked to, but the answer gets lost. */
  swallowsAnswers = false;
  /** The error code it answers actions with. */
  refuses: number | null = null;
  /** The actions it did, as `Switch.Set {"id":0,"on":true}` or `/relay/0?turn=on`. */
  readonly actions: string[] = [];
  nonce = 1000;
  /** The Zigbee radio; null when the device has none. */
  zigbee: { enable: boolean; network: string } | null = null;
  /** POST RPC calls it got, as `Zigbee.SetConfig {"config":{"enable":true}}`. */
  readonly rpcCalls: string[] = [];
  /** The frames the device got, oldest first. */
  readonly frames: { method: string; src?: string; auth?: Fields; params?: Fields }[] = [];
  readonly httpRequests: string[] = [];
  connections = 0;
  private readonly sockets = new Set<WebSocket>();
  private readonly unanswered: ServerResponse[] = [];

  private constructor(
    private readonly server: Server,
    private readonly wss: WebSocketServer,
    readonly generation: number,
  ) {}

  static async start(generation = 2): Promise<FakeShelly> {
    const server = createServer();
    const wss = new WebSocketServer({ server, path: '/rpc' });
    const fake = new FakeShelly(server, wss, generation);
    server.on('request', (request, response) => fake.answerHttp(request, response));
    wss.on('connection', (socket, request) => fake.accept(socket, request.socket));
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
    return fake;
  }

  get port(): number {
    return (this.server.address() as AddressInfo).port;
  }

  get rpcUrl(): string {
    return `ws://127.0.0.1:${this.port}/rpc`;
  }

  get openConnections(): number {
    return this.sockets.size;
  }

  /** Changes the status and tells every connection, like the device does: only the changed fields. */
  notify(changes: Fields, method = 'NotifyStatus'): void {
    for (const [key, change] of Object.entries(changes)) {
      const before = this.status[key];
      this.status = {
        ...this.status,
        [key]: change && typeof change === 'object' ? { ...(before as Fields), ...change } : change,
      };
    }
    this.send(method, { ts: 1, ...changes });
  }

  /** A push of a button on an input, as Gen2 and later report it. */
  push(component: string, event: string): void {
    this.send('NotifyEvent', { ts: 1, events: [{ component, id: Number(component.split(':')[1]), event, ts: 1 }] });
  }

  private send(method: string, params: Fields): void {
    const frame = JSON.stringify({ src: 'shelly', dst: 'attraccess', method, params });
    for (const socket of this.sockets) socket.send(frame);
  }

  /** Answers the HTTP requests left open while it was silent. */
  releaseHttp(): void {
    for (const response of this.unanswered.splice(0)) response.end(JSON.stringify(this.status));
  }

  disconnectAll(): void {
    for (const socket of this.sockets) socket.terminate();
  }

  async stop(): Promise<void> {
    this.disconnectAll();
    this.wss.close();
    this.server.closeAllConnections();
    await new Promise<void>((resolve) => this.server.close(() => resolve()));
  }

  private accept(socket: WebSocket, connection: Socket): void {
    this.connections++;
    this.sockets.add(socket);
    socket.on('close', () => this.sockets.delete(socket));
    socket.on('message', (data) => {
      const { id, src, method, params, auth } = JSON.parse(data.toString());
      this.frames.push({ method, src, auth, params });
      if (this.silent) return;
      const reply = this.replyTo(method, params, auth);
      if (this.swallowsAnswers && this.actions.length > 0) return;
      connection.cork();
      socket.send(JSON.stringify({ id, src: 'shelly', dst: src, ...reply }));
      const change = this.changeAfterReply;
      this.changeAfterReply = null;
      if (change) this.notify(change);
      connection.uncork();
    });
  }

  private replyTo(method: string, params: Fields | undefined, auth: Fields | undefined): Fields {
    if (this.answersError) return { error: { code: 503, message: 'busy' } };
    if (method === 'Shelly.GetDeviceInfo') return { result: this.info() };
    if (!this.allows(auth)) return { error: { code: 401, message: this.challenge() } };
    if (method === 'Shelly.GetStatus') return { result: this.status };
    if (this.refuses !== null) return { error: { code: this.refuses, message: 'no' } };
    this.actions.push(`${method} ${JSON.stringify(params)}`);
    return { result: null };
  }

  /** What every Shelly says about itself without a password. */
  private info(): Fields {
    const protectedDevice = this.password !== null;
    return this.generation === 1
      ? { type: this.model, mac: this.mac, auth: protectedDevice }
      : {
          id: 'shelly',
          mac: this.mac,
          model: this.model,
          gen: this.generation,
          ver: this.firmware,
          auth_en: protectedDevice,
        };
  }

  private challenge(): string {
    return JSON.stringify({ auth_type: 'digest', nonce: this.nonce, nc: 1, realm: 'shelly', algorithm: 'SHA-256' });
  }

  private allows(auth: Fields | undefined): boolean {
    if (this.password === null) return true;
    if (!auth || auth.nonce !== this.nonce) return false;
    const ha1 = sha256(`admin:shelly:${this.password}`);
    const ha2 = sha256('dummy_method:dummy_uri');
    return auth.response === sha256(`${ha1}:${auth.nonce}:${auth.nc}:${auth.cnonce}:auth:${ha2}`);
  }

  private answerRpc(method: string, request: IncomingMessage, response: ServerResponse): void {
    let body = '';
    request.on('data', (chunk) => (body += chunk));
    request.on('end', () => {
      this.rpcCalls.push(`${method} ${body}`);
      const zigbee = this.zigbee;
      if (!zigbee || (this.refuses !== null && method !== 'Zigbee.GetConfig')) {
        response.writeHead(zigbee ? (this.refuses as number) : 404).end('No handler');
        return;
      }
      const answer = (value: unknown) => response.writeHead(200).end(JSON.stringify(value));
      if (method === 'Zigbee.GetConfig') return answer({ enable: zigbee.enable });
      if (method === 'Zigbee.GetStatus') return answer({ network_state: zigbee.network });
      if (method === 'Zigbee.SetConfig') {
        zigbee.enable = JSON.parse(body).config.enable;
        zigbee.network = zigbee.enable ? 'initializing' : 'disabled';
        return answer({ restart_required: true });
      }
      if (method === 'Zigbee.StartNetworkSteering') zigbee.network = 'steering';
      return answer(null);
    });
  }

  private answerHttp(request: IncomingMessage, response: ServerResponse): void {
    this.httpRequests.push(request.url ?? '');
    if (this.silent) {
      this.unanswered.push(response);
      return;
    }
    const path = request.url ?? '';
    if (path === '/shelly') {
      response.end(JSON.stringify(this.info()));
      return;
    }
    const basic = `Basic ${Buffer.from(`admin:${this.password}`).toString('base64')}`;
    if (this.password !== null && request.headers.authorization !== basic) {
      response.writeHead(401, { 'WWW-Authenticate': 'Basic realm="shelly"' }).end('{}');
      return;
    }
    if (path === '/status') {
      response.writeHead(200, { 'Content-Type': 'application/json' }).end(JSON.stringify(this.status));
      return;
    }
    if (request.method === 'POST' && path.startsWith('/rpc/')) {
      this.answerRpc(path.slice('/rpc/'.length), request, response);
      return;
    }
    if (this.refuses !== null) {
      response.writeHead(this.refuses).end('no');
      return;
    }
    this.actions.push(path);
    if (this.swallowsAnswers) this.unanswered.push(response);
    else response.writeHead(200).end(JSON.stringify({ ison: !path.includes('off') }));
  }
}

/** The plugin's `fetch` with device addresses leading to fake devices; any other address cannot be reached. */
export function fetchVia(devices: Record<string, FakeShelly>): typeof fetch {
  const real = global.fetch;
  return (async (input: string, init?: RequestInit) => {
    const url = new URL(input);
    const device = devices[url.hostname];
    if (!device) throw new TypeError('fetch failed', { cause: { code: 'EHOSTUNREACH' } });
    return real(`http://127.0.0.1:${device.port}${url.pathname}${url.search}`, init);
  }) as typeof fetch;
}

export async function until(check: () => unknown, what: string, timeoutMs = 5000): Promise<void> {
  const deadline = Date.now() + timeoutMs;
  while (!(await check())) {
    if (Date.now() > deadline) throw new Error(`Timed out waiting for ${what}`);
    await new Promise((resolve) => setTimeout(resolve, 5));
  }
}
