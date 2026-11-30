/** Device ids are built from database ids, never from names, so a rename keeps a device's history in the SCADA. */
export const resourceDeviceId = (resourceId: number): string => `resource-${resourceId}`;
export const readerDeviceId = (readerId: number): string => `reader-${readerId}`;
/** Plugin readers have ids of their own, so they need their own namespace. */
export const pluginReaderDeviceId = (readerId: number): string => `reader-plugin-${readerId}`;
/**
 * `+`, `/` and `#` would break the MQTT topic the id is part of; control characters, whitespace, lone surrogates and
 * invisible format characters would make it invalid or unreadable. Each becomes `_`. Names and keys may contain `-`,
 * so two plugins can arrive at the same id; the snapshot publishes neither of them then.
 */
export const pluginDeviceId = (pluginName: string, key: string): string =>
  `plugin-${pluginName.replace(/[+/#\s\p{Cc}\p{Cf}\p{Cs}\p{Z}]/gu, '_')}-${key}`;

export const READER_DEVICE_PREFIX = 'reader-';
export const PLUGIN_DEVICE_PREFIX = 'plugin-';
export const RESOURCE_DEVICE_PREFIX = 'resource-';
