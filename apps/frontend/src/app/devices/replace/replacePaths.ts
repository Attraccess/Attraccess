export const DUPLICATES_PATH = '/devices/duplicates';

export const replaceMqttDevicePath = (id: string): string => `/devices/mqtt/${encodeURIComponent(id)}/replace`;

/** The provider whose devices can take over from an MQTT device. */
export const ZIGBEE_PROVIDER = 'zigbee2mqtt';
