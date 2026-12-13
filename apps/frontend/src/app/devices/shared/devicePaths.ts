export const DEVICES_PATH = '/devices';
export const NEW_DEVICE_PATH = '/devices/custom/new';
export const FIND_DEVICES_PATH = '/devices/custom/find';

export const devicePath = ({ provider, id }: { provider: string; id: string }): string =>
  `/devices/${encodeURIComponent(provider)}/${encodeURIComponent(id)}/details`;

export const editDevicePath = (id: string): string => `/devices/custom/${encodeURIComponent(id)}/edit`;
export const COMPANION_SETTINGS_PATH = '/devices/companion';
