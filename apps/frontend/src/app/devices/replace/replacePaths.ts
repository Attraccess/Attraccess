export const DUPLICATES_PATH = '/devices/duplicates';

export const replaceMqttDevicePath = (id: string): string => `/devices/mqtt/${encodeURIComponent(id)}/replace`;

/** The provider whose devices can take over from an MQTT device. */
export const ZIGBEE_PROVIDER = 'zigbee2mqtt';

/** A Zigbee device that is there: one that flows still name after it went cannot take over anything. */
export const isZigbeeTarget = (device: { provider: string; missing?: string | null }): boolean =>
  device.provider === ZIGBEE_PROVIDER && !device.missing;
