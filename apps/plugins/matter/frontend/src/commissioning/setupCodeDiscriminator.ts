// The discriminator a setup code names, to mark the Bluetooth device that fits it. Nothing here keeps, logs or sends
// the code: it is read in memory and only the discriminator comes out.

/** A discriminator from a setup code: all 12 bits (QR payload) or the upper 4 only (`short`, manual code). */
export interface CodeDiscriminator {
  value: number;
  short: boolean;
}

/** The base38 alphabet of the QR payload (Matter Core § 5.1.3.1). */
const BASE38 = '0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZ-.';
/** Characters per chunk and the bytes each encodes: 5 → 3, 4 → 2, 2 → 1. */
const CHUNK_BYTES: Readonly<Record<number, number>> = { 5: 3, 4: 2, 2: 1 };
/** Version (3), vendor id (16), product id (16), commissioning flow (2), discovery capabilities (8). */
const DISCRIMINATOR_OFFSET = 3 + 16 + 16 + 2 + 8;
const DISCRIMINATOR_BITS = 12;
/** The fixed part of the payload, padding included: 88 bits. */
const PAYLOAD_BYTES = 11;

/** The bytes of base38 text, or null when it is not base38. Chunks are little-endian, least significant char first. */
function decodeBase38(text: string): Uint8Array | null {
  const bytes: number[] = [];
  for (let start = 0; start < text.length; start += 5) {
    const chunk = text.slice(start, start + 5);
    const size = CHUNK_BYTES[chunk.length];
    if (size === undefined) return null;
    let value = 0;
    for (let index = chunk.length - 1; index >= 0; index -= 1) {
      const digit = BASE38.indexOf(chunk[index]);
      if (digit < 0) return null;
      value = value * 38 + digit;
    }
    if (value >= 2 ** (size * 8)) return null;
    for (let index = 0; index < size; index += 1) {
      bytes.push(value & 0xff);
      value = Math.floor(value / 256);
    }
  }
  return Uint8Array.from(bytes);
}

/** `count` bits from `offset`, least significant bit first (the QR payload's bit order). */
function readBits(bytes: Uint8Array, offset: number, count: number): number {
  let value = 0;
  for (let bit = 0; bit < count; bit += 1) {
    const position = offset + bit;
    if ((bytes[position >> 3] >> (position & 7)) & 1) value |= 1 << bit;
  }
  return value;
}

/**
 * The discriminator a setup code names: a manual code (11 or 21 digits) carries the short one, the upper 4 of 12 bits
 * (Matter Core § 5.1.4.1); a QR payload (`MT:` plus base38, § 5.1.3) carries all 12. Null for anything else, and for a
 * QR text holding several payloads (`*`).
 */
export function discriminatorOfCode(code: string): CodeDiscriminator | null {
  if (/^[0-9]{11}([0-9]{10})?$/.test(code)) {
    const first = Number(code[0]);
    const second = Number(code.slice(1, 6));
    return { value: ((first & 0x3) << 2) | ((second >> 14) & 0x3), short: true };
  }
  if (!code.startsWith('MT:')) return null;
  const bytes = decodeBase38(code.slice(3));
  if (!bytes || bytes.length < PAYLOAD_BYTES) return null;
  return { value: readBits(bytes, DISCRIMINATOR_OFFSET, DISCRIMINATOR_BITS), short: false };
}
