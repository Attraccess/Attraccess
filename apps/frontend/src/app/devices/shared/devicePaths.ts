export const DEVICES_PATH = '/devices';
/** Opens the "Add device" picker on top of the list. */
export const NEW_DEVICE_PATH = '/devices/new';
export const COMPANION_SETTINGS_PATH = '/devices/companion';
/** The plugins' own sections, such as the Matter network, are on the Settings page. */
export const PLUGIN_SETTINGS_PATH = '/settings';

/** Tabs of the device page; plugins add their own after these. */
export const CORE_DEVICE_TABS = ['overview', 'settings', 'flows'] as const;
export type CoreDeviceTab = (typeof CORE_DEVICE_TABS)[number];

/** The device page, or one of its tabs. The overview is the page itself. */
export const devicePath = ({ provider, id }: { provider: string; id: string }, tab?: string): string =>
  `/devices/${encodeURIComponent(provider)}/${encodeURIComponent(id)}${tab && tab !== 'overview' ? `/${encodeURIComponent(tab)}` : ''}`;

/** Where a device is changed: the Settings tab of its page. */
export const editDevicePath = (provider: string, id: string): string => devicePath({ provider, id }, 'settings');

/** The add page of one option of the picker. */
export const addDevicePath = (provider: string, option: string): string =>
  `/devices/new/${encodeURIComponent(provider)}/${encodeURIComponent(option)}`;
