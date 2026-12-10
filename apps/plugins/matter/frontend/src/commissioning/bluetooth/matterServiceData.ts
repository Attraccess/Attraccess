// Matter's commissionable BLE service data (Matter Core § 5.4.2.5.6), as Web Bluetooth reports it: opcode 0, a 12-bit
// discriminator, vendor and product id, little-endian.

export const MATTER_SERVICE = 0xfff6;
export const MATTER_SERVICE_UUID = '0000fff6-0000-1000-8000-00805f9b34fb';
export const MATTER_C1 = '18ee2ef5-263d-4559-959f-4f9c429f9d11';
export const MATTER_C2 = '18ee2ef5-263d-4559-959f-4f9c429f9d12';
export const MATTER_C3 = '64630238-8772-45f2-b87d-748a83218f04';

export interface MatterAdvertisement {
  discriminator: number;
  vendorId: number;
  productId: number;
}

export function parseMatterServiceData(data: DataView | undefined): MatterAdvertisement | null {
  if (!data || data.byteLength < 7 || data.getUint8(0) !== 0) return null;
  return {
    discriminator: data.getUint16(1, true) & 0x0fff,
    vendorId: data.getUint16(3, true),
    productId: data.getUint16(5, true),
  };
}

/**
 * Whether an advertised discriminator fits the setup code's: a manual code carries only its upper 4 bits (short
 * discriminator), a QR code all 12. Unknown on either side counts as a match; the sidecar decides with what it has.
 */
export function discriminatorMatches(
  advertised: number | undefined,
  fromCode: { value: number; short: boolean } | null,
) {
  if (advertised === undefined || fromCode === null) return true;
  return fromCode.short ? advertised >> 8 === fromCode.value : advertised === fromCode.value;
}

/**
 * The discriminator a setup code names: a manual code (11 or 21 digits) carries the short one, the upper 4 of 12 bits
 * (Matter Core § 5.1.4.1). A QR payload yields null here; the sidecar compares the full value itself.
 */
export function discriminatorOfCode(code: string): { value: number; short: boolean } | null {
  if (!/^[0-9]{11}([0-9]{10})?$/.test(code)) return null;
  const first = Number(code[0]);
  const second = Number(code.slice(1, 6));
  return { value: ((first & 0x3) << 2) | ((second >> 14) & 0x3), short: true };
}

export const toBase64 = (bytes: Uint8Array): string => {
  let binary = '';
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary);
};
export const fromBase64 = (value: string): Uint8Array => Uint8Array.from(atob(value), (char) => char.charCodeAt(0));
