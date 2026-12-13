// Which Shelly it is. The IP address says only where a device answers, and another one can answer there tomorrow; the
// MAC address stays. Both generations name it in `GET /shelly`, which never needs a password.

/** The MAC address in a device's answer as twelve upper-case hex digits, or null without a usable one. */
export function hardwareIdOf(info: unknown): string | null {
  const mac = (info as { mac?: unknown } | null)?.mac;
  if (typeof mac !== 'string') return null;
  const digits = mac.replace(/[:.-]/g, '').toUpperCase();
  return /^[0-9A-F]{12}$/.test(digits) ? digits : null;
}

/** Another Shelly answers at the address of this one, so nothing said there is about it. */
export class OtherDeviceError extends Error {
  constructor(ipAddress: string) {
    super(`Another Shelly answers at ${ipAddress} now. Search for devices to find the new address of this one.`);
    this.name = 'OtherDeviceError';
  }
}

export function assertSameDevice(info: unknown, device: { hardwareId: string | null; ipAddress: string }): void {
  if (device.hardwareId !== null && hardwareIdOf(info) !== device.hardwareId) {
    throw new OtherDeviceError(device.ipAddress);
  }
}

const UNKNOWN = 'unknown:';

/** Stands for the address of a device whose last one was taken over by another device. Addresses are unique. */
export const unknownAddress = (id: number): string => `${UNKNOWN}${id}`;
export const ADDRESS_UNKNOWN = 'The address of this Shelly is not known any more. Search for devices to find it.';
export const isUnknownAddress = (ipAddress: string): boolean => ipAddress.startsWith(UNKNOWN);
