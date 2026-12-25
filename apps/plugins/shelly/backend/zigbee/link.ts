// The Zigbee2MQTT device a Shelly became, as stored.

export interface ZigbeeLink {
  /** The IEEE address, which is the device ID of Zigbee2MQTT devices. */
  deviceId: string;
  /** Part keys of the Shelly to those of the Zigbee device. */
  parts: Record<string, string>;
}

export const IEEE = /^0x[0-9a-f]{16}$/;

/** Null when the value is no usable link. */
export function linkOf(value: unknown): ZigbeeLink | null {
  const { deviceId, parts = {} } = (value ?? {}) as { deviceId?: unknown; parts?: unknown };
  if (typeof deviceId !== 'string' || !IEEE.test(deviceId)) return null;
  if (typeof parts !== 'object' || parts === null || Array.isArray(parts)) return null;
  const entries = Object.entries(parts as Record<string, unknown>);
  if (entries.length > 32 || entries.some(([from, to]) => from.length > 40 || typeof to !== 'string' || to.length > 40))
    return null;
  return { deviceId, parts: Object.fromEntries(entries) as Record<string, string> };
}

/** The link as its columns hold it; null without one that can be used. */
export function storedZigbeeLink(
  deviceId: string | null | undefined,
  parts: string | null | undefined,
): ZigbeeLink | null {
  if (!deviceId) return null;
  try {
    return linkOf({ deviceId, parts: JSON.parse(parts ?? '{}') });
  } catch {
    return null;
  }
}

/** The Zigbee address a Shelly most likely has: its MAC address with `fffe` in the middle. */
export function zigbeeAddressOf(hardwareId: string): string {
  return `0x${hardwareId.slice(0, 6)}fffe${hardwareId.slice(6)}`.toLowerCase();
}
