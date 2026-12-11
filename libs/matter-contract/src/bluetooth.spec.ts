import {
  MAX_WIFI_PASSPHRASE_BYTES,
  MAX_WIFI_SSID_BYTES,
  bleDeviceSchema,
  bluetoothCommissioningSchema,
  carrierReasonSchema,
  wifiCredentialsSchema,
} from './bluetooth';
import {
  commissioningFailureCodeSchema,
  commissioningFailureSchema,
  commissioningProgressPayloadSchema,
  commissioningRequestSchema,
  commissioningSessionSchema,
  commissioningStepSchema,
} from './families';

const wifi = (ssid: string, passphrase: string) => wifiCredentialsSchema.safeParse({ ssid, passphrase }).success;

describe('Wi-Fi credentials', () => {
  it('bounds the SSID to 1..32 bytes of UTF-8', () => {
    expect(MAX_WIFI_SSID_BYTES).toBe(32);
    expect(wifi('a', '')).toBe(true);
    expect(wifi('a'.repeat(32), '')).toBe(true);
    expect(wifi('', '')).toBe(false);
    expect(wifi('a'.repeat(33), '')).toBe(false);
    // 16 umlauts are 32 bytes; 17 are 34 bytes although only 17 characters.
    expect(wifi('ä'.repeat(16), '')).toBe(true);
    expect(wifi('ä'.repeat(17), '')).toBe(false);
    // One emoji is four bytes.
    expect(wifi('📶'.repeat(8), '')).toBe(true);
    expect(wifi(`${'📶'.repeat(8)}a`, '')).toBe(false);
  });

  it('accepts an empty passphrase (open network), a WPA passphrase of 8..63 bytes, or a 64-digit hex key', () => {
    expect(MAX_WIFI_PASSPHRASE_BYTES).toBe(64);
    expect(wifi('Lab', '')).toBe(true);
    expect(wifi('Lab', 'a'.repeat(8))).toBe(true);
    expect(wifi('Lab', 'a'.repeat(63))).toBe(true);
    expect(wifi('Lab', '0123456789abcdefABCDEF'.repeat(3).slice(0, 64))).toBe(true);
    for (const passphrase of [
      'a',
      'a'.repeat(7),
      'x'.repeat(64),
      'g'.repeat(64),
      `${'0'.repeat(63)} `,
      'a'.repeat(65),
    ]) {
      expect(wifi('Lab', passphrase)).toBe(false);
    }
  });

  it('counts a passphrase in UTF-8 bytes, as it reaches the device', () => {
    // Four umlauts are eight bytes; 32 are 64 bytes, which only a hex key may have.
    expect(wifi('Lab', 'ä'.repeat(4))).toBe(true);
    expect(wifi('Lab', `${'ä'.repeat(31)}a`)).toBe(true);
    expect(wifi('Lab', 'ä'.repeat(32))).toBe(false);
    expect(wifi('Lab', 'äöü')).toBe(false);
  });

  it('refuses anything but the two fields', () => {
    expect(wifiCredentialsSchema.safeParse({ ssid: 'Lab', passphrase: '', security: 'wpa2' }).success).toBe(false);
    expect(wifiCredentialsSchema.safeParse({ ssid: 'Lab' }).success).toBe(false);
  });
});

describe('the Bluetooth start variant', () => {
  const bluetooth = { carrier: 'browser', device: {}, wifi: { ssid: 'Lab', passphrase: 'correct horse' } };

  it('is an optional part of the commissioning request', () => {
    expect(commissioningRequestSchema.safeParse({ setupCode: '34970112332', bluetooth }).success).toBe(true);
    expect(
      commissioningRequestSchema.safeParse({
        setupCode: '34970112332',
        bluetooth: {
          ...bluetooth,
          carrier: 'reader',
          device: { discriminator: 0xfff, vendorId: 0xfff1, productId: 1 },
        },
      }).success,
    ).toBe(true);
    expect(commissioningRequestSchema.safeParse({ setupCode: '34970112332', bluetooth: {} }).success).toBe(false);
  });

  it('names a browser or a reader carrier, a device with bounded identifiers, and nothing else', () => {
    expect(bluetoothCommissioningSchema.safeParse({ ...bluetooth, carrier: 'phone' }).success).toBe(false);
    expect(bluetoothCommissioningSchema.safeParse({ ...bluetooth, extra: 1 }).success).toBe(false);
    expect(bleDeviceSchema.safeParse({ discriminator: 0x1000 }).success).toBe(false);
    expect(bleDeviceSchema.safeParse({ vendorId: 0x10000 }).success).toBe(false);
    expect(bleDeviceSchema.safeParse({ productId: -1 }).success).toBe(false);
    expect(bleDeviceSchema.safeParse({ address: 'AA:BB:CC:DD:EE:FF' }).success).toBe(false);
  });
});

describe('Bluetooth outcomes', () => {
  it('has the connecting_ble step, before PASE', () => {
    const steps = commissioningStepSchema.options;
    expect(steps).toContain('connecting_ble');
    expect(steps.indexOf('connecting_ble')).toBeLessThan(steps.indexOf('pase'));
    expect(steps.indexOf('network_setup')).toBeLessThan(steps.indexOf('case'));
  });

  it.each(['network_unsupported', 'wifi_failed', 'ble_disconnected', 'wrong_device', 'carrier_unavailable'])(
    'knows the failure code %s',
    (code) => {
      expect(commissioningFailureCodeSchema.safeParse(code).success).toBe(true);
      expect(commissioningFailureSchema.safeParse({ code }).success).toBe(true);
    },
  );

  it('names why a carrier went away as a cause only', () => {
    for (const carrierReason of carrierReasonSchema.options) {
      expect(commissioningFailureSchema.safeParse({ code: 'carrier_unavailable', carrierReason }).success).toBe(true);
    }
    expect(
      commissioningFailureSchema.safeParse({ code: 'ble_disconnected', carrierReason: 'disconnected' }).success,
    ).toBe(true);
    expect(commissioningFailureSchema.safeParse({ code: 'carrier_unavailable', carrierReason: 'oops' }).success).toBe(
      false,
    );
    expect(
      commissioningFailureSchema.safeParse({ code: 'carrier_unavailable', carrierReason: 'reader_busy', detail: 'x' })
        .success,
    ).toBe(false);
  });

  it('keeps the Wi-Fi credentials out of sessions and progress events', () => {
    for (const schema of [commissioningSessionSchema, commissioningProgressPayloadSchema]) {
      for (const key of Object.keys(schema.shape))
        expect(['bluetooth', 'wifi', 'ssid', 'passphrase']).not.toContain(key);
    }
    const id = '11111111-1111-4111-8111-111111111111';
    const progress = { sessionId: id, step: 'connecting_ble', state: 'running', nodeId: null, failure: null };
    expect(commissioningProgressPayloadSchema.safeParse(progress).success).toBe(true);
    expect(commissioningProgressPayloadSchema.safeParse({ ...progress, wifi: { ssid: 'Lab' } }).success).toBe(false);
  });
});
