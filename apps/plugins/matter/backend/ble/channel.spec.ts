import {
  BLE_CHANNEL_PATH,
  bleClientMessageSchema,
  encodeGattValue,
  type BleClientMessage,
  type BleServerMessage,
  type CarrierReason,
} from '@attraccess/matter-contract';
import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { WebSocket, WebSocketServer } from 'ws';
import { CarrierFailure, type GattCarrier } from './carrier';
import { BleChannel } from './channel';

const SESSION = '6f1b7d2e-1b2c-4d5e-8f90-0123456789ab';

/** A carrier whose answers the test decides. */
class ScriptedCarrier implements GattCarrier {
  readonly calls: string[] = [];
  fail: CarrierFailure | Error | undefined;
  #indication: ((segment: Uint8Array) => void) | undefined;
  #lost: ((reason: CarrierReason) => void) | undefined;

  async connect() {
    this.calls.push('connect');
    if (this.fail) throw this.fail;
    return { mtu: 185 };
  }
  async write(segment: Uint8Array) {
    this.calls.push(`write:${segment[0]}`);
    if (this.fail) throw this.fail;
  }
  async read() {
    this.calls.push('read');
    return Uint8Array.of(0x15, 0x18);
  }
  async disconnect() {
    this.calls.push('disconnect');
  }
  onIndication(listener: (segment: Uint8Array) => void) {
    this.#indication = listener;
  }
  onLost(listener: (reason: CarrierReason) => void) {
    this.#lost = listener;
  }
  indicate(segment: Uint8Array) {
    this.#indication?.(segment);
  }
  lose(reason: CarrierReason) {
    this.#lost?.(reason);
  }
}

/** The sidecar's BLE seam as the plugin sees it: attach, then GATT requests; the test scripts its answers. */
class FakeSeam {
  readonly received: BleClientMessage[] = [];
  readonly sockets: WebSocket[] = [];
  /** How the seam answers an attach: accept it, refuse it, or close without a word. */
  onAttach: 'attach' | 'error' | 'close' | 'garbage' = 'attach';
  attachAttempts = 0;
  readonly server: Server;
  readonly #wss = new WebSocketServer({ noServer: true });

  constructor() {
    this.server = createServer();
    this.server.on('upgrade', (req, socket, head) => {
      if (req.url !== BLE_CHANNEL_PATH) return socket.destroy();
      this.#wss.handleUpgrade(req, socket, head, (ws) => this.accept(ws));
    });
  }

  get url() {
    return `http://127.0.0.1:${(this.server.address() as AddressInfo).port}`;
  }

  accept(ws: WebSocket) {
    this.sockets.push(ws);
    ws.on('message', (data) => {
      const message = bleClientMessageSchema.parse(JSON.parse(String(data)));
      this.received.push(message);
      if (message.type !== 'attach') return;
      this.attachAttempts += 1;
      if (this.onAttach === 'attach') return this.send(ws, { type: 'attached', sessionId: message.sessionId });
      if (this.onAttach === 'error') {
        return this.send(ws, {
          type: 'error',
          error: { code: 'not_found', message: 'no session', correlationId: 'c', details: {} },
        } as never);
      }
      if (this.onAttach === 'garbage') return ws.send('not json');
      ws.close();
    });
  }

  send(ws: WebSocket, message: BleServerMessage) {
    ws.send(JSON.stringify(message));
  }

  request(id: number, request: Extract<BleServerMessage, { type: 'request' }>['request']) {
    this.send(this.sockets[this.sockets.length - 1], { type: 'request', id, request });
  }

  async waitFor(count: number) {
    const deadline = Date.now() + 5_000;
    while (this.received.length < count && Date.now() < deadline) await new Promise((r) => setTimeout(r, 10));
    return this.received;
  }
}

describe('BleChannel', () => {
  let seam: FakeSeam;
  let carrier: ScriptedCarrier;
  let ended: number;

  beforeEach(async () => {
    seam = new FakeSeam();
    await new Promise<void>((resolve) => seam.server.listen(0, '127.0.0.1', resolve));
    carrier = new ScriptedCarrier();
    ended = 0;
  });

  afterEach(async () => {
    for (const socket of seam.sockets) socket.terminate();
    await new Promise((resolve) => seam.server.close(resolve));
  });

  const channel = (onEnded: () => void = () => (ended += 1)) =>
    new BleChannel(
      { url: seam.url, headers: (correlationId) => ({ 'x-correlation-id': correlationId }), tls: {} as never },
      SESSION,
      carrier,
      onEnded,
    );

  it('attaches its session and answers the GATT requests through the carrier, indications in between', async () => {
    const link = channel();
    await link.open();
    expect(seam.received[0]).toMatchObject({ type: 'attach', sessionId: SESSION });

    seam.request(1, { op: 'connect' });
    seam.request(2, { op: 'write', value: encodeGattValue(Uint8Array.of(9, 0, 0, 0)) });
    seam.request(3, { op: 'read' });
    await seam.waitFor(4);
    carrier.indicate(Uint8Array.of(5, 0, 0, 0));
    seam.request(4, { op: 'disconnect' });
    const messages = await seam.waitFor(6);
    expect(messages.slice(1)).toEqual([
      { type: 'connected', id: 1, mtu: 185 },
      { type: 'done', id: 2 },
      { type: 'done', id: 3, value: encodeGattValue(Uint8Array.of(0x15, 0x18)) },
      { type: 'indication', value: encodeGattValue(Uint8Array.of(5, 0, 0, 0)) },
      { type: 'done', id: 4 },
    ]);
    expect(carrier.calls).toEqual(['connect', 'write:9', 'read', 'disconnect', 'disconnect']);
    expect(ended).toBe(1);
  });

  it('reports a failed GATT request with the carrier reason and ends', async () => {
    const link = channel();
    await link.open();
    carrier.fail = new CarrierFailure('reader_offline');
    seam.request(1, { op: 'connect' });
    expect((await seam.waitFor(2))[1]).toEqual({ type: 'failed', id: 1, reason: 'reader_offline' });
    expect(ended).toBe(1);
  });

  it('hides any other failure as carrier_error', async () => {
    const link = channel();
    await link.open();
    carrier.fail = new Error('reader exploded with secrets');
    seam.request(1, { op: 'write', value: encodeGattValue(Uint8Array.of(1, 0, 0, 0)) });
    expect((await seam.waitFor(2))[1]).toEqual({ type: 'failed', id: 1, reason: 'carrier_error' });
  });

  it('tells the sidecar when the carrier loses the link, and ends', async () => {
    const link = channel();
    await link.open();
    carrier.lose('disconnected');
    expect((await seam.waitFor(2))[1]).toEqual({ type: 'lost', reason: 'disconnected' });
    expect(ended).toBe(1);
  });

  it('ends on release, on a closed socket and on a message outside the contract', async () => {
    const released = channel();
    await released.open();
    seam.send(seam.sockets[0], { type: 'release' });
    await until(() => ended === 1);

    const closed = channel();
    await closed.open();
    seam.sockets[1].close();
    await until(() => ended === 2);

    const garbage = channel();
    await garbage.open();
    seam.sockets[2].send('{"type":"nonsense"}');
    await until(() => ended === 3);
    expect(carrier.calls.filter((call) => call === 'disconnect')).toHaveLength(3);
  });

  it('retries an attach the sidecar refuses until its session waits, and gives up on abort', async () => {
    seam.onAttach = 'error';
    const abort = new AbortController();
    const link = channel();
    const opening = link.open(abort.signal);
    await until(() => seam.attachAttempts >= 2);
    seam.onAttach = 'attach';
    await opening;
    expect(seam.attachAttempts).toBeGreaterThanOrEqual(3);

    seam.onAttach = 'close';
    const aborted = new AbortController();
    const other = channel();
    const failing = other.open(aborted.signal);
    await until(() => seam.attachAttempts >= 4);
    aborted.abort();
    await expect(failing).rejects.toEqual(new CarrierFailure('browser_gone'));
  });

  it('answers with the real cause when the carrier is lost before the attach succeeds', async () => {
    seam.onAttach = 'error';
    // Its own counter: a channel of an earlier test may still end while this one runs.
    const onEnded = jest.fn();
    const link = channel(onEnded);
    const opening = link.open();
    await until(() => seam.attachAttempts >= 1);
    // The reader session closed while the sidecar's session was not waiting yet: keep attaching.
    carrier.lose('reader_access_denied');
    seam.onAttach = 'attach';
    await opening;
    seam.request(1, { op: 'connect' });
    const messages = await seam.waitFor(seam.attachAttempts + 1);
    expect(messages.at(-1)).toEqual({ type: 'failed', id: 1, reason: 'reader_access_denied' });
    expect(carrier.calls).not.toContain('connect');
    await until(() => onEnded.mock.calls.length === 1);
  });

  it('does not attach once closed, and closing is idempotent', async () => {
    const link = channel();
    link.close();
    link.close();
    await expect(link.open()).rejects.toEqual(new CarrierFailure('carrier_error'));
    expect(seam.attachAttempts).toBe(0);
  });

  it('retries an attach answered with garbage, until closed', async () => {
    seam.onAttach = 'garbage';
    const onEnded = jest.fn();
    const link = channel(onEnded);
    const opening = link.open();
    await until(() => seam.attachAttempts >= 2);
    link.close();
    await expect(opening).rejects.toEqual(new CarrierFailure('carrier_error'));
    // An attach that never succeeded is no carrier loss.
    expect(onEnded).not.toHaveBeenCalled();
  });
});

async function until(condition: () => boolean, timeoutMs = 5_000) {
  const deadline = Date.now() + timeoutMs;
  while (!condition()) {
    if (Date.now() > deadline) throw new Error('timed out');
    await new Promise((resolve) => setTimeout(resolve, 10));
  }
}
