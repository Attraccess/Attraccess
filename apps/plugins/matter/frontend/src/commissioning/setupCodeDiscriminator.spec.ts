import { describe, expect, it } from 'vitest';
import { discriminatorOfCode } from './setupCodeDiscriminator';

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
