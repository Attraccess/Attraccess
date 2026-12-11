import { bleServerMessageSchema, encodeGattValue, type BleServerMessage } from '@attraccess/matter-contract';
import { GattCarrierError } from './gatt-carrier';
import { SocketGattCarrier } from './socket-carrier';

describe('SocketGattCarrier', () => {
  const setup = (timeoutMs?: number) => {
    const sent: BleServerMessage[] = [];
    const carrier = new SocketGattCarrier((message) => sent.push(bleServerMessageSchema.parse(message)), timeoutMs);
    const lost: string[] = [];
    carrier.onLost((reason) => lost.push(reason));
    const idOf = (index: number) => (sent[index] as { id: number }).id;
    return { carrier, sent, lost, idOf };
  };

  it('sends each GATT request and settles it with its own answer, in any order', async () => {
    const { carrier, sent, idOf } = setup();
    const connected = carrier.connect();
    const written = carrier.write(Uint8Array.of(1, 2, 3, 4));
    const read = carrier.read();
    expect(sent.map((message) => message.type === 'request' && message.request.op)).toEqual([
      'connect',
      'write',
      'read',
    ]);
    expect(sent[1]).toMatchObject({ request: { value: encodeGattValue(Uint8Array.of(1, 2, 3, 4)) } });

    carrier.handle({ type: 'done', id: idOf(2), value: encodeGattValue(Uint8Array.of(0x15, 0x18)) });
    carrier.handle({ type: 'done', id: idOf(1) });
    carrier.handle({ type: 'connected', id: idOf(0), mtu: 185 });
    expect(await connected).toEqual({ mtu: 185 });
    await expect(written).resolves.toBeUndefined();
    expect(await read).toEqual(Uint8Array.of(0x15, 0x18));
    // An answer nobody waits for is ignored.
    carrier.handle({ type: 'done', id: idOf(1) });
  });

  it('reads an empty C3 as no bytes and refuses a connect answered as anything but connected', async () => {
    const { carrier, idOf } = setup();
    const read = carrier.read();
    carrier.handle({ type: 'done', id: idOf(0) });
    expect(await read).toEqual(new Uint8Array());
    const connect = carrier.connect();
    carrier.handle({ type: 'done', id: idOf(1) });
    await expect(connect).rejects.toEqual(new GattCarrierError('carrier_error'));
  });

  it('delivers indications in order until the carrier is lost', () => {
    const { carrier } = setup();
    const indications: number[] = [];
    carrier.onIndication((segment) => indications.push(segment[0]));
    carrier.handle({ type: 'indication', value: encodeGattValue(Uint8Array.of(7, 0, 0, 0)) });
    carrier.handle({ type: 'indication', value: encodeGattValue(Uint8Array.of(8, 0, 0, 0)) });
    carrier.handle({ type: 'lost', reason: 'disconnected' });
    carrier.handle({ type: 'indication', value: encodeGattValue(Uint8Array.of(9, 0, 0, 0)) });
    expect(indications).toEqual([7, 8]);
  });

  it('ends on a failed request: the pending and every later request reject with its reason', async () => {
    const { carrier, idOf, lost } = setup();
    const first = carrier.write(Uint8Array.of(1, 0, 0, 0));
    const second = carrier.write(Uint8Array.of(2, 0, 0, 0));
    carrier.handle({ type: 'failed', id: idOf(0), reason: 'reader_offline' });
    await expect(first).rejects.toEqual(new GattCarrierError('reader_offline'));
    await expect(second).rejects.toEqual(new GattCarrierError('reader_offline'));
    await expect(carrier.read()).rejects.toEqual(new GattCarrierError('reader_offline'));
    expect(carrier.lostReason).toBe('reader_offline');
    // The first reason stays; listeners hear it once.
    carrier.lose('carrier_error');
    expect(lost).toEqual(['reader_offline']);
  });

  it('gives up a request that gets no answer in time', async () => {
    jest.useFakeTimers();
    try {
      const { carrier, lost } = setup(1_000);
      const written = carrier.write(Uint8Array.of(1, 0, 0, 0));
      jest.advanceTimersByTime(1_001);
      await expect(written).rejects.toEqual(new GattCarrierError('carrier_error'));
      expect(lost).toEqual(['carrier_error']);
    } finally {
      jest.useRealTimers();
    }
  });

  it('disconnects once, only when connected, and never throws', async () => {
    const { carrier, sent, idOf } = setup();
    await carrier.disconnect();
    expect(sent).toHaveLength(0);
    const connected = carrier.connect();
    carrier.handle({ type: 'connected', id: idOf(0), mtu: 247 });
    await connected;
    const disconnected = carrier.disconnect();
    carrier.handle({ type: 'done', id: idOf(1) });
    await disconnected;
    await carrier.disconnect();
    expect(sent.filter((message) => message.type === 'request' && message.request.op === 'disconnect')).toHaveLength(1);
  });

  it('does not report the loss that follows its own disconnect', async () => {
    // matter.js closes the channel itself (a PASE or exchange timeout): the plugin then reports the link down, or its
    // socket closes. That is the disconnect asked for, not a lost link.
    const { carrier, sent, idOf, lost } = setup();
    const connected = carrier.connect();
    carrier.handle({ type: 'connected', id: idOf(0), mtu: 247 });
    await connected;
    const disconnected = carrier.disconnect();
    carrier.handle({ type: 'lost', reason: 'disconnected' });
    await disconnected;
    carrier.lose('carrier_error');
    expect(lost).toEqual([]);
    expect(carrier.lostReason).toBeUndefined();
    // The link is down all the same: later requests fail.
    await expect(carrier.write(Uint8Array.of(1, 0, 0, 0))).rejects.toEqual(new GattCarrierError('disconnected'));
    expect(sent.filter((message) => message.type === 'request' && message.request.op === 'disconnect')).toHaveLength(1);
  });

  it('reports losses again once it connects anew after its own disconnect', async () => {
    const { carrier, idOf, lost } = setup();
    const first = carrier.connect();
    carrier.handle({ type: 'connected', id: idOf(0), mtu: 247 });
    await first;
    const disconnected = carrier.disconnect();
    carrier.handle({ type: 'done', id: idOf(1) });
    await disconnected;
    const second = carrier.connect();
    carrier.handle({ type: 'connected', id: idOf(2), mtu: 247 });
    await second;
    carrier.handle({ type: 'lost', reason: 'out_of_range' });
    expect(lost).toEqual(['out_of_range']);
    expect(carrier.lostReason).toBe('out_of_range');
  });

  it('aborts a connect when its signal fires', async () => {
    const { carrier } = setup();
    const abort = new AbortController();
    const connected = carrier.connect(abort.signal);
    abort.abort();
    await expect(connected).rejects.toEqual(new GattCarrierError('carrier_error'));
  });
});
