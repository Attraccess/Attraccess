import { describe, expect, it } from 'vitest';
import { discriminatorOfCode, transportOfCode } from './setupCodeDiscriminator';

// Vectors from matter.js 0.18 (QrPairingCodeCodec / ManualPairingCodeCodec, vendor 0xFFF1, product 0x8000,
// passcode 20202021); the first QR payload is the Matter Core example.
describe('discriminatorOfCode', () => {
  it.each([
    ['MT:Y.K9042C00KA0648G00', 3840],
    ['MT:Y.K9042C00YZ.548G00', 0],
    ['MT:Y.K90CEK01YZ.548G00', 1],
    ['MT:Y.K90S0.03O20648G00', 0x5a3],
    ['MT:Y.K90-C714Z60648G00', 0xabc],
    ['MT:Y.K90MBW17DB0648G00', 0xfff],
  ])('reads all 12 bits from the QR payload %s', (code, value) => {
    expect(discriminatorOfCode(code)).toEqual({ value, short: false });
  });

  it.each([
    ['34970112332', 0xf],
    ['23331712339', 0xa],
    ['11693312331', 0x5],
    ['00054912336', 0x0],
  ])('reads the upper 4 bits from the manual code %s', (code, value) => {
    expect(discriminatorOfCode(code)).toEqual({ value, short: true });
  });

  it.each([
    'MT:',
    'MT:Y.K9042C00',
    'MT:Y.K9042C00KA0648G0',
    'MT:y.K9042C00KA0648G00',
    'MT:Y.K9042C00KA0648G00*MT:Y.K9042C00KA0648G00',
    'MT:ZZZZZ2C00KA0648G00',
    '3497011233',
    'hello',
  ])('knows no discriminator for %s', (code) => {
    expect(discriminatorOfCode(code)).toBeNull();
  });
});

// Same device (discriminator 3840), encoded by matter.js with different discovery capabilities.
describe('transportOfCode', () => {
  it.each([
    ['BLE only', 'MT:Y.K9042C00KA0648G00', { first: 'bluetooth', bluetoothFallback: false }],
    ['the IP network only', 'MT:Y.K90AFN00KA0648G00', { first: 'network', bluetoothFallback: false }],
    ['BLE and the IP network', 'MT:Y.K90GSY00KA0648G00', { first: 'network', bluetoothFallback: true }],
  ])('reads a QR payload naming %s', (_name, code, transport) => {
    expect(transportOfCode(code)).toEqual(transport);
  });

  it.each([
    ['nothing', 'MT:Y.K90-Q000KA0648G00'],
    ['Soft-AP only', 'MT:Y.K90KE600KA0648G00'],
    ['Wi-Fi PAF only', 'MT:Y.K90M3810KA0648G00'],
  ])('reads a QR payload naming %s like a manual code: the network, then Bluetooth', (_name, code) => {
    expect(transportOfCode(code)).toEqual({ first: 'network', bluetoothFallback: true });
  });

  it('tries the network first and then Bluetooth for a manual code, which says nothing about discovery', () => {
    expect(transportOfCode('34970112332')).toEqual({ first: 'network', bluetoothFallback: true });
    expect(transportOfCode('749701123365521327694')).toEqual({ first: 'network', bluetoothFallback: true });
  });

  it('starts on the network, without a fallback, for a QR text it cannot read', () => {
    expect(transportOfCode('MT:Y.K9042C00KA0648G00*MT:Y.K9042C00KA0648G00')).toEqual({
      first: 'network',
      bluetoothFallback: false,
    });
  });
});
