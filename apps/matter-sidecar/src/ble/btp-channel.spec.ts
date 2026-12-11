import type { Bytes } from '@matter/main';
import { BtpChannel, BTP_CLIENT_WINDOW } from './btp-channel';
import { FakeGattCarrier } from './fake-gatt-carrier.test-utils';

const message = (length: number, seed = 1) => Uint8Array.from({ length }, (_, index) => (index * 7 + seed) & 0xff);
const tick = () => new Promise((resolve) => setImmediate(resolve));
async function until(condition: () => boolean, timeoutMs = 5_000) {
  const end = Date.now() + timeoutMs;
  while (!condition()) {
    if (Date.now() > end) throw new Error('condition not met in time');
    await new Promise((resolve) => setTimeout(resolve, 5));
  }
}

describe('BtpChannel over a fake GATT carrier', () => {
  let carrier: FakeGattCarrier;
  let channel: BtpChannel | undefined;
  const messages: Uint8Array[] = [];

  const open = (options: Partial<Parameters<typeof BtpChannel.open>[1]> = {}) =>
    BtpChannel.open(carrier, {
      address: 'carrier-test',
      onMessage: (_channel, data: Bytes) => messages.push(Uint8Array.from(data as Uint8Array)),
      ...options,
    });

  beforeEach(() => {
    carrier = new FakeGattCarrier();
    messages.length = 0;
  });

  afterEach(async () => {
    await channel?.close();
    channel = undefined;
    await carrier.close();
  });

  it('runs the BTP handshake: connects, writes the request to C1 and takes the response from C2', async () => {
    channel = await open();
    expect(carrier.connected).toBe(true);
    expect(carrier.writes).toHaveLength(1);
    // The handshake request: management opcode 0x6C, version 4, the segment size (MTU 247 - 3) and our window.
    const request = carrier.writes[0];
    expect(request[1]).toBe(0x6c);
    expect(request[2] & 0x0f).toBe(4);
    expect(request[6] | (request[7] << 8)).toBe(244);
    expect(request[8]).toBe(BTP_CLIENT_WINDOW);
    expect(carrier.peripheral).toBeDefined();
  });

  it('derives the segment size from the carrier MTU (23 gives the 20-byte minimum)', async () => {
    carrier = new FakeGattCarrier(23);
    channel = await open();
    const request = carrier.writes[0];
    expect(request[6] | (request[7] << 8)).toBe(20);
    await channel.send(message(100));
    await until(() => carrier.received.length === 1);
    expect(carrier.writes.slice(1).every((segment) => segment.length <= 20)).toBe(true);
    expect(carrier.received[0]).toEqual(message(100));
  });

  it('keeps several segments in flight up to the device window instead of awaiting each write', async () => {
    channel = await open();
    carrier.holdWrites = true;
    const sent = channel.send(message(1_200));
    await until(() => carrier.writes.length > 2);
    await tick();
    // Window 4 with the last slot reserved for an ack: three segments go out before a single write was answered.
    expect(carrier.writes.length - 1).toBe(3);
    carrier.releaseWrites();
    await sent;
    await until(() => carrier.received.length === 1);
    expect(carrier.received[0]).toEqual(message(1_200));
  });

  it('reassembles a fragmented message the device indicates on C2', async () => {
    channel = await open();
    await carrier.deviceSends(message(900, 3));
    await until(() => messages.length === 1);
    expect(messages[0]).toEqual(message(900, 3));
  });

  it('carries several messages in both directions in order', async () => {
    channel = await open();
    for (let index = 0; index < 3; index++) await channel.send(message(300, index));
    await until(() => carrier.received.length === 3);
    expect(carrier.received).toEqual([message(300, 0), message(300, 1), message(300, 2)]);
    await carrier.deviceSends(message(50, 9));
    await until(() => messages.length === 1);
    expect(messages[0]).toEqual(message(50, 9));
  });

  it('closes when the carrier loses the link mid-flow and reports the reason', async () => {
    const lost: string[] = [];
    channel = await open({ onLost: (reason) => lost.push(reason) });
    const closed = new Promise<void>((resolve) => channel?.closed.once(resolve));
    carrier.holdWrites = true;
    void channel.send(message(1_000)).catch(() => undefined);
    await until(() => carrier.writes.length > 1);
    carrier.lose('disconnected');
    await closed;
    expect(lost).toEqual(['disconnected']);
    expect(channel.isClosed).toBe(true);
    await expect(channel.send(message(10))).rejects.toThrow();
  });

  it('closes when a write the carrier already accepted fails later', async () => {
    channel = await open();
    const closed = new Promise<void>((resolve) => channel?.closed.once(resolve));
    carrier.holdWrites = true;
    await channel.send(message(100));
    carrier.lose('reader_access_denied');
    await closed;
    expect(channel.isClosed).toBe(true);
  });

  it('fails the open when it is aborted during the handshake and disconnects the carrier', async () => {
    carrier.silent = true;
    const abort = new AbortController();
    const opening = open({ abort: abort.signal });
    await until(() => carrier.writes.length === 1);
    abort.abort();
    await expect(opening).rejects.toThrow(/aborted/);
    expect(carrier.connected).toBe(false);
    expect(carrier.disconnects).toBe(1);
  });

  it('fails the open when the handshake response misses its deadline', async () => {
    carrier.silent = true;
    await expect(open({ handshakeTimeoutMs: 50 })).rejects.toThrow(/handshake response/);
    expect(carrier.connected).toBe(false);
  });

  it('fails the open when the carrier is lost during the handshake', async () => {
    carrier.silent = true;
    const opening = open();
    await until(() => carrier.writes.length === 1);
    carrier.lose('out_of_range');
    await expect(opening).rejects.toThrow(/lost during the BTP handshake/);
  });
});
