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
  nonce = 1000;
  /** The frames the device got, oldest first. */
  readonly frames: { method: string; src?: string; auth?: Fields }[] = [];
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
    const frame = JSON.stringify({ src: 'shelly', dst: 'attraccess', method, params: { ts: 1, ...changes } });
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
      const { id, src, method, auth } = JSON.parse(data.toString());
      this.frames.push({ method, src, auth });
      if (this.silent) return;
      if (this.answersError) {
        socket.send(JSON.stringify({ id, error: { code: 503, message: 'busy' } }));
        return;
      }
      const reply = this.allows(auth) ? { result: this.status } : { error: { code: 401, message: this.challenge() } };
      connection.cork();
      socket.send(JSON.stringify({ id, src: 'shelly', dst: src, ...reply }));
      const change = this.changeAfterReply;
      this.changeAfterReply = null;
      if (change) this.notify(change);
      connection.uncork();
    });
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

  private answerHttp(request: IncomingMessage, response: ServerResponse): void {
    this.httpRequests.push(request.url ?? '');
    if (this.silent) {
      this.unanswered.push(response);
      return;
    }
    const basic = `Basic ${Buffer.from(`admin:${this.password}`).toString('base64')}`;
    if (this.password !== null && request.headers.authorization !== basic) {
      response.writeHead(401, { 'WWW-Authenticate': 'Basic realm="shelly"' }).end('{}');
      return;
    }
    response.writeHead(200, { 'Content-Type': 'application/json' }).end(JSON.stringify(this.status));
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
  while (!check()) {
    if (Date.now() > deadline) throw new Error(`Timed out waiting for ${what}`);
    await new Promise((resolve) => setTimeout(resolve, 5));
  }
}
