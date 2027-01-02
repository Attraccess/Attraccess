import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { WebSocketServer, type WebSocket } from 'ws';
import type { MatterConnectionService } from '../connection/connection.service';
import { fakeContext, waitFor } from '../testing/matter-harness.test-utils';
import { MatterStorageService } from './service';
import { MatterSidecarStore } from './store';

/** The sidecar's end of the storage channel, as far as the plugin is concerned. */
class FakeStorageSidecar {
  readonly sockets: WebSocket[] = [];
  readonly messages: Record<string, unknown>[] = [];
  refuse: string | null = null;
  upgrades = 0;
  private server!: Server;

  async start() {
    const wss = new WebSocketServer({ noServer: true });
    this.server = createServer();
    this.server.on('upgrade', (req, socket, head) => {
      socket.on('error', () => undefined);
      this.upgrades += 1;
      if (this.refuse) {
        const body = JSON.stringify({
          error: { code: this.refuse, message: 'no', correlationId: crypto.randomUUID(), retryable: false },
        });
        socket.end(`HTTP/1.1 409 x\r\ncontent-length: ${body.length}\r\nconnection: close\r\n\r\n${body}`);
        return;
      }
      wss.handleUpgrade(req, socket, head, (ws) => {
        this.sockets.push(ws);
        ws.on('message', (data) => {
          const message = JSON.parse(String(data));
          this.messages.push(message);
          if (message.type === 'attach') {
            this.send({
              type: 'attached',
              fabric: { state: 'uninitialized', fabricId: null, rootCertFingerprint: null },
            });
          }
          if (message.type === 'detach') this.send({ type: 'detached' });
        });
      });
    });
    await new Promise<void>((resolve) => this.server.listen(0, '127.0.0.1', resolve));
  }
  get url() {
    return `http://127.0.0.1:${(this.server.address() as AddressInfo).port}`;
  }
  send(message: unknown) {
    this.sockets.at(-1)?.send(JSON.stringify(message));
  }
  async stop() {
    for (const socket of this.sockets) socket.terminate();
    this.server.closeAllConnections();
    await new Promise((resolve) => this.server.close(resolve));
  }
}

describe('keeping the storage attached', () => {
  let sidecar: FakeStorageSidecar;
  let url: string;
  let connected: boolean;
  const listeners = new Set<() => void>();
  let stopping: () => Promise<void>;
  let service: MatterStorageService;

  const setConnected = (value: boolean) => {
    connected = value;
    for (const listener of listeners) listener();
  };

  beforeEach(async () => {
    sidecar = new FakeStorageSidecar();
    await sidecar.start();
    url = sidecar.url;
    connected = false;
    listeners.clear();
    const connectionService = {
      connection: {
        status: () => ({ state: connected ? 'connected' : 'degraded' }),
        onStateChange: (listener: () => void) => {
          listeners.add(listener);
          return () => listeners.delete(listener);
        },
        channelTarget: () => (connected ? { url, headers: () => ({}), tls: {} } : null),
      },
      beforeStopping: (task: () => Promise<void>) => {
        stopping = task;
        return () => undefined;
      },
    } as unknown as MatterConnectionService;
    service = new MatterStorageService(fakeContext().context, connectionService);
    service.onModuleInit();
  });
  afterEach(async () => {
    await service.onModuleDestroy();
    setConnected(false);
    await sidecar.stop();
    jest.restoreAllMocks();
  });

  const state = (expected: string) => waitFor(() => service.status().state === expected, 8_000);

  it('attaches once connected, serves requests from the plugin table and drops with the connection', async () => {
    expect(service.status().state).toBe('detached');
    setConnected(true);
    await state('attached');
    sidecar.send({
      type: 'request',
      id: 1,
      request: { op: 'commit', changes: [{ type: 'set', context: ['controller'], values: { k: 'v' } }] },
    });
    sidecar.send({ type: 'request', id: 2, request: { op: 'get', context: ['controller'], key: 'k' } });
    await waitFor(() => sidecar.messages.filter((message) => message.type === 'response').length === 2);
    expect(sidecar.messages.slice(1)).toEqual([
      { type: 'response', id: 1, result: {} },
      { type: 'response', id: 2, result: { value: 'v' } },
    ]);
    setConnected(false);
    await state('detached');
  });

  const commit = (id: number, value: string) => ({
    type: 'request',
    id,
    request: { op: 'commit', changes: [{ type: 'set', context: ['c'], values: { k: value } }] },
  });
  const deferred = () => {
    let settle!: (outcome: Error | null) => void;
    const promise = new Promise<Record<string, unknown>>((resolve, reject) => {
      settle = (outcome) => (outcome ? reject(outcome) : resolve({}));
    });
    return { promise, settle };
  };

  it('answers a failed request with a failure, refuses the requests queued behind it and closes', async () => {
    const first = deferred();
    const handle = jest.spyOn(MatterSidecarStore.prototype, 'handle').mockReturnValueOnce(first.promise);
    setConnected(true);
    await state('attached');
    sidecar.send(commit(1, 'a'));
    await waitFor(() => handle.mock.calls.length === 1);
    sidecar.send(commit(2, 'b'));
    // Request 2 waits behind request 1 in the plugin's queue.
    await new Promise((resolve) => setTimeout(resolve, 100));
    first.settle(new Error('database down'));

    await waitFor(() => sidecar.messages.filter((message) => message.type === 'failure').length === 2);
    expect(sidecar.messages.slice(1, 3)).toEqual([
      { type: 'failure', id: 1, message: expect.any(String) },
      { type: 'failure', id: 2, message: expect.any(String) },
    ]);
    // Commit 2 never reached the table: it would land without commit 1.
    expect(handle).toHaveBeenCalledTimes(1);
    await waitFor(() => sidecar.sockets[0].readyState === sidecar.sockets[0].CLOSED);
  });

  it('attaches again only after the previous channel finished its last commit', async () => {
    jest.spyOn(Math, 'random').mockReturnValue(0);
    const slow = deferred();
    const handle = jest.spyOn(MatterSidecarStore.prototype, 'handle').mockReturnValueOnce(slow.promise);
    setConnected(true);
    await state('attached');
    sidecar.send(commit(1, 'a'));
    await waitFor(() => handle.mock.calls.length === 1);
    // The sidecar gave up on the commit and dropped the channel; the database still runs it.
    sidecar.sockets[0].terminate();
    await state('detached');
    await new Promise((resolve) => setTimeout(resolve, 300));
    expect(sidecar.upgrades).toBe(1);

    slow.settle(null);
    await state('attached');
    expect(sidecar.upgrades).toBe(2);
  });

  it('waits for a commit still running before it finishes stopping', async () => {
    const slow = deferred();
    jest.spyOn(MatterSidecarStore.prototype, 'handle').mockReturnValueOnce(slow.promise);
    setConnected(true);
    await state('attached');
    sidecar.send(commit(1, 'a'));
    await waitFor(() => sidecar.sockets.length === 1);
    let finished = false;
    const destroyed = service.onModuleDestroy().then(() => (finished = true));
    await new Promise((resolve) => setTimeout(resolve, 300));
    expect(finished).toBe(false);
    slow.settle(null);
    await destroyed;
    expect(finished).toBe(true);
  });

  it('reports another owner and tries again until the storage is free', async () => {
    sidecar.refuse = 'storage_owned';
    setConnected(true);
    await state('owned_elsewhere');
    sidecar.refuse = null;
    await state('attached');
    expect(sidecar.upgrades).toBeGreaterThan(1);
  });

  it('never offers the storage over plain HTTP to another machine', async () => {
    url = 'http://matter.example:8581';
    setConnected(true);
    await state('insecure_transport');
    expect(sidecar.upgrades).toBe(0);
  });

  it('detaches before the plugin stops, so the sidecar can write what it buffers', async () => {
    setConnected(true);
    await state('attached');
    await stopping();
    expect(sidecar.messages.at(-1)).toEqual({ type: 'detach' });
  });

  it('detaches gracefully when it is destroyed, also while the connection closes', async () => {
    setConnected(true);
    await state('attached');
    const destroyed = service.onModuleDestroy();
    setConnected(false);
    await destroyed;
    expect(sidecar.messages.at(-1)).toEqual({ type: 'detach' });
    expect(service.status().state).toBe('detached');
  });
});
