import {
  BLE_CHANNEL_PATH,
  MATTER_BLE,
  MAX_BLE_CHANNEL_MESSAGE_BYTES,
  MAX_BTP_INDICATION_BYTES,
  MAX_BTP_SEGMENT_BYTES,
  MAX_C3_BYTES,
  bleClientMessageSchema,
  bleServerMessageSchema,
  btpIndicationSchema,
  btpSegmentSchema,
  decodeGattValue,
  encodeGattValue,
  gattRequestSchema,
} from './ble-channel';
import { WIRE_VERSION } from './constants';

const bytes = (length: number) => encodeGattValue(new Uint8Array(length).fill(0xa5));
const id = '11111111-1111-4111-8111-111111111111';

describe('the BLE carrier channel', () => {
  it('names the Matter BLE service and characteristics and its own path', () => {
    expect(BLE_CHANNEL_PATH).toBe('/v1/commissioning/ble');
    expect(MATTER_BLE.serviceUuid).toBe('0000fff6-0000-1000-8000-00805f9b34fb');
    expect(MATTER_BLE.c1).toBe('18ee2ef5-263d-4559-959f-4f9c429f9d11');
    expect(MATTER_BLE.c2).toBe('18ee2ef5-263d-4559-959f-4f9c429f9d12');
    expect(MATTER_BLE.c3).toBe('64630238-8772-45f2-b87d-748a83218f04');
  });

  it('carries GATT values as base64 both ways', () => {
    const value = Uint8Array.of(0, 1, 0x7f, 0x80, 0xff);
    expect(decodeGattValue(encodeGattValue(value))).toEqual(value);
    expect(encodeGattValue(new Uint8Array())).toBe('');
  });

  it('bounds a BTP segment to 2..244 bytes, counted in bytes rather than base64 characters', () => {
    expect(MAX_BTP_SEGMENT_BYTES).toBe(244);
    // A keep-alive is the smallest segment: flags and sequence number.
    for (const length of [2, 3, 20, 243, 244]) expect(btpSegmentSchema.safeParse(bytes(length)).success).toBe(true);
    // 245 and 246 bytes encode to as many base64 characters as 244 bytes do.
    for (const length of [0, 1, 245, 246, 300]) expect(btpSegmentSchema.safeParse(bytes(length)).success).toBe(false);
    for (const value of ['AAAA=', 'AA AA', 'AAAAA', '****', 'AAA=A===']) {
      expect(btpSegmentSchema.safeParse(value).success).toBe(false);
    }
  });

  it('accepts indications up to 3 bytes over the segment size, as matter.js does', () => {
    expect(MAX_BTP_INDICATION_BYTES).toBe(247);
    for (const length of [2, 244, 245, 247]) expect(btpIndicationSchema.safeParse(bytes(length)).success).toBe(true);
    for (const length of [1, 248]) expect(btpIndicationSchema.safeParse(bytes(length)).success).toBe(false);
    const indication = (length: number) =>
      bleClientMessageSchema.safeParse({ type: 'indication', value: bytes(length) }).success;
    expect([246, 247, 248].map(indication)).toEqual([true, true, false]);
  });

  it('bounds a C3 value to 512 bytes and every message to the channel limit', () => {
    expect(MAX_C3_BYTES).toBe(512);
    const done = (length: number) => bleClientMessageSchema.safeParse({ type: 'done', id: 1, value: bytes(length) });
    expect(done(0).success).toBe(true);
    expect(done(512).success).toBe(true);
    expect(done(513).success).toBe(false);
    expect(JSON.stringify({ type: 'done', id: 2 ** 31 - 1, value: bytes(512) }).length).toBeLessThan(
      MAX_BLE_CHANNEL_MESSAGE_BYTES,
    );
  });

  it('accepts an ATT MTU of 23..517', () => {
    const connected = (mtu: number) => bleClientMessageSchema.safeParse({ type: 'connected', id: 1, mtu }).success;
    expect([22, 23, 185, 517, 518, 23.5].map(connected)).toEqual([false, true, true, true, false, false]);
  });

  it('knows only the GATT operations Matter commissioning needs', () => {
    for (const request of [
      { op: 'connect' },
      { op: 'read' },
      { op: 'disconnect' },
      { op: 'write', value: bytes(20) },
    ]) {
      expect(gattRequestSchema.safeParse(request).success).toBe(true);
    }
    for (const request of [{ op: 'notify' }, { op: 'write' }, { op: 'read', uuid: MATTER_BLE.c3 }]) {
      expect(gattRequestSchema.safeParse(request).success).toBe(false);
    }
  });

  it('accepts each plugin message exactly as the contract has it', () => {
    const valid = [
      { type: 'attach', wireVersion: WIRE_VERSION, sessionId: id },
      { type: 'connected', id: 1, mtu: 247 },
      { type: 'done', id: 1 },
      { type: 'failed', id: 1, reason: 'reader_busy' },
      { type: 'indication', value: bytes(20) },
      { type: 'lost', reason: 'browser_gone' },
    ];
    for (const message of valid) {
      expect(bleClientMessageSchema.safeParse(message).success).toBe(true);
      expect(bleClientMessageSchema.safeParse({ ...message, extra: 1 }).success).toBe(false);
    }
    const invalid = [
      { type: 'attach', wireVersion: WIRE_VERSION + 1, sessionId: id },
      { type: 'attach', wireVersion: WIRE_VERSION, sessionId: 'not-a-uuid' },
      { type: 'done', id: 0 },
      { type: 'done', id: 2 ** 31 },
      { type: 'failed', id: 1, reason: 'something else' },
      { type: 'failed', id: 1, reason: 'reader_busy', message: 'details' },
      { type: 'lost' },
      { type: 'request', id: 1, request: { op: 'connect' } },
    ];
    for (const message of invalid) expect(bleClientMessageSchema.safeParse(message).success).toBe(false);
  });

  it('accepts each sidecar message exactly as the contract has it', () => {
    const valid = [
      { type: 'attached', sessionId: id },
      { type: 'request', id: 7, request: { op: 'write', value: bytes(244) } },
      { type: 'release' },
      {
        type: 'error',
        error: { code: 'not_found', message: 'There is no such session.', correlationId: id, retryable: false },
      },
    ];
    for (const message of valid) {
      expect(bleServerMessageSchema.safeParse(message).success).toBe(true);
      expect(bleServerMessageSchema.safeParse({ ...message, extra: 1 }).success).toBe(false);
    }
    expect(
      bleServerMessageSchema.safeParse({ type: 'request', id: 7, request: { op: 'write', value: bytes(245) } }).success,
    ).toBe(false);
    expect(bleServerMessageSchema.safeParse({ type: 'indication', value: bytes(20) }).success).toBe(false);
  });
});
