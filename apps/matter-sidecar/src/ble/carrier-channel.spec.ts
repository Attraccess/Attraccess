import {
  BLE_CHANNEL_PATH,
  COMPATIBILITY_TABLE,
  WIRE_VERSION,
  bleServerMessageSchema,
  type BleServerMessage,
} from '@attraccess/matter-contract';
import { createServer, type IncomingMessage, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import type { Duplex } from 'node:stream';
import { WebSocket } from 'ws';
import { ApiError } from '../api-error';
import { TokenAuthenticator } from '../auth';
import { createLogger } from '../logger';
import { TEST_TOKEN, configWith } from '../testing/config';
import { validHeaders } from '../testing/headers';
import { BleCarrierChannel, type CarrierAttachTarget } from './carrier-channel';
import type { SocketGattCarrier } from './socket-carrier';

const running = { sidecar: COMPATIBILITY_TABLE[0].sidecar, matterJs: COMPATIBILITY_TABLE[0].matterJs };
const SESSION = '6f1b7d2e-1b2c-4d5e-8f90-0123456789ab';

type Options = { draining?: boolean; target?: CarrierAttachTarget | null };

function channelWith(options: Options = {}) {
  const logger = createLogger(() => undefined);
  return new BleCarrierChannel({
    config: configWith(),
    running,
    logger,
    auth: new TokenAuthenticator([TEST_TOKEN], logger),
    isDraining: () => options.draining ?? false,
    target: () => (options.target === undefined ? { attachCarrier: () => undefined } : options.target),
    heartbeatMs: 50,
  });
}

/** Drives the upgrade with a fake socket and returns the refusal the channel wrote. */
function refusalOf(channel: BleCarrierChannel, headers: Record<string, string | undefined>) {
  let written = '';
  const socket = {
    on: () => socket,
    once: () => socket,
    end: (data: string) => (written = data),
    destroy: () => undefined,
    write: (data: string) => (written += data),
  };
  const req = { method: 'GET', url: BLE_CHANNEL_PATH, headers: validHeaders({ host: '127.0.0.1:8581', ...headers }) };
  channel.handleUpgrade(req as unknown as IncomingMessage, socket as unknown as Duplex, Buffer.alloc(0), '127.0.0.1');
  const [head, body] = written.split('\r\n\r\n');
  return written ? { status: Number(head.split(' ')[1]), code: JSON.parse(body).error?.code } : null;
}

describe('BleCarrierChannel refusals', () => {
  it('refuses before anything else: origin, token, draining, no Bluetooth', () => {
    expect(refusalOf(channelWith(), { origin: 'https://evil.example' })).toMatchObject({ code: 'forbidden_origin' });
    expect(refusalOf(channelWith(), { authorization: undefined })).toMatchObject({ status: 401, code: 'unauthorized' });
    expect(refusalOf(channelWith({ draining: true }), {})).toMatchObject({ code: 'sidecar_unavailable' });
    expect(refusalOf(channelWith({ target: null }), {})).toMatchObject({ code: 'unsupported_capability' });
  });
});

describe('BleCarrierChannel connections', () => {
  let server: Server;
  let channel: BleCarrierChannel;
  let port: number;
  let attaches: { sessionId: string; carrier: SocketGattCarrier; release: () => void }[];
  let refuse: ApiError | Error | undefined;

  beforeEach(async () => {
    attaches = [];
    refuse = undefined;
    channel = channelWith({
      target: {
        attachCarrier: (sessionId, carrier, release) => {
          if (refuse) throw refuse;
          attaches.push({ sessionId, carrier, release });
        },
      },
    });
    server = createServer();
    server.on('upgrade', (req, socket, head) => channel.handleUpgrade(req, socket, head, '127.0.0.1'));
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
    port = (server.address() as AddressInfo).port;
  });

  afterEach(async () => {
    channel.terminate();
    await new Promise((resolve) => server.close(resolve));
  });

  async function open() {
    const socket = new WebSocket(`ws://127.0.0.1:${port}${BLE_CHANNEL_PATH}`, { headers: validHeaders() });
    const received: BleServerMessage[] = [];
    const closed = new Promise<{ code: number; reason: string }>((resolve) =>
      socket.on('close', (code, reason) => resolve({ code, reason: String(reason) })),
    );
    socket.on('message', (data) => received.push(bleServerMessageSchema.parse(JSON.parse(String(data)))));
    await new Promise((resolve, reject) => socket.once('open', resolve).once('error', reject));
    const send = (message: unknown) => socket.send(typeof message === 'string' ? message : JSON.stringify(message));
    const next = async (count: number) => {
      const deadline = Date.now() + 5_000;
      while (received.length < count && Date.now() < deadline) await new Promise((resolve) => setTimeout(resolve, 10));
      return received;
    };
    return { socket, send, next, closed, received };
  }

  const attach = { type: 'attach', wireVersion: WIRE_VERSION, sessionId: SESSION };

  it('attaches one session, carries its GATT traffic and releases it', async () => {
    const client = await open();
    client.send(attach);
    expect((await client.next(1))[0]).toEqual({ type: 'attached', sessionId: SESSION });
    const { carrier, release } = attaches[0];
    const connected = carrier.connect();
    const [, request] = await client.next(2);
    expect(request).toMatchObject({ type: 'request', request: { op: 'connect' } });
    client.send({ type: 'connected', id: (request as { id: number }).id, mtu: 247 });
    expect(await connected).toEqual({ mtu: 247 });

    // A second attach on the same connection is refused.
    client.send(attach);
    const refused = await client.next(3);
    expect(refused[2]).toMatchObject({ type: 'error', error: { code: 'validation_failed' } });
    await client.closed;
    // The server sees the close after the client does.
    await until(() => carrier.lostReason === 'carrier_error');
    release();
  });

  it('closes with release when the session no longer needs the carrier', async () => {
    const client = await open();
    client.send(attach);
    await client.next(1);
    attaches[0].release();
    expect((await client.next(2))[1]).toEqual({ type: 'release' });
    expect(await client.closed).toMatchObject({ code: 1000, reason: 'released' });
  });

  it('refuses traffic before an attach and messages outside the contract', async () => {
    const early = await open();
    early.send({ type: 'lost', reason: 'disconnected' });
    expect((await early.next(1))[0]).toMatchObject({ type: 'error', error: { code: 'validation_failed' } });
    await early.closed;

    const garbage = await open();
    garbage.send('not json');
    expect((await garbage.next(1))[0]).toMatchObject({ type: 'error', error: { code: 'validation_failed' } });
    await garbage.closed;
  });

  it('passes the refusal of an unknown session on, and hides any other failure', async () => {
    refuse = new ApiError('not_found', 'There is no Bluetooth commissioning session waiting for a carrier.');
    const unknown = await open();
    unknown.send(attach);
    expect((await unknown.next(1))[0]).toMatchObject({ type: 'error', error: { code: 'not_found' } });
    await unknown.closed;

    refuse = new Error('database on fire');
    const broken = await open();
    broken.send(attach);
    const [reply] = await broken.next(1);
    expect(reply).toMatchObject({ type: 'error', error: { code: 'internal_error' } });
    expect(JSON.stringify(reply)).not.toContain('database on fire');
    await broken.closed;
  });

  it('refuses more connections than Bluetooth sessions can use', async () => {
    const clients = await Promise.all([open(), open(), open(), open()]);
    const fifth = new WebSocket(`ws://127.0.0.1:${port}${BLE_CHANNEL_PATH}`, { headers: validHeaders() });
    const status = await new Promise<number>((resolve) =>
      fifth.on('unexpected-response', (_req, res) => resolve(res.statusCode ?? 0)),
    );
    expect(status).toBe(409);
    for (const client of clients) client.socket.close();
  });

  it('closes every connection on shutdown, and the carrier counts as lost', async () => {
    const client = await open();
    client.send(attach);
    await client.next(1);
    channel.closeAll(1001, 'going away');
    expect(await client.closed).toMatchObject({ code: 1001 });
    await until(() => attaches[0].carrier.lostReason === 'carrier_error');
  });
});

async function until(condition: () => boolean, timeoutMs = 5_000) {
  const deadline = Date.now() + timeoutMs;
  while (!condition()) {
    if (Date.now() > deadline) throw new Error('timed out');
    await new Promise((resolve) => setTimeout(resolve, 10));
  }
}
