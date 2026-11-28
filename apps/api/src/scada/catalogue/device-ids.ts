/** Device ids are built from database ids, never from names, so a rename keeps a device's history in the SCADA. */
export const resourceDeviceId = (resourceId: number): string => `resource-${resourceId}`;
export const readerDeviceId = (readerId: number): string => `reader-${readerId}`;
/** Plugin readers have ids of their own, so they need their own namespace. */
export const pluginReaderDeviceId = (readerId: number): string => `reader-plugin-${readerId}`;
/** `+`, `/` and `#` would break the MQTT topic the id is part of. */
export const pluginDeviceId = (pluginName: string, key: string): string =>
  `plugin-${pluginName.replace(/[+/#]/g, '_')}-${key}`;

export const READER_DEVICE_PREFIX = 'reader-';
export const PLUGIN_DEVICE_PREFIX = 'plugin-';
export const RESOURCE_DEVICE_PREFIX = 'resource-';
