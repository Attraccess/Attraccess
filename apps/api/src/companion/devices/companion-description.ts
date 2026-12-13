import {
  MAIN_DEVICE_PART,
  type DeviceAction,
  type DeviceDescription,
  type DeviceEvent,
  type DeviceHealth,
  type DevicePart,
  type DeviceState,
  type DeviceText,
} from '@attraccess/plugins-backend-sdk';

/** What flow nodes store as `provider`. */
export const COMPANION_PROVIDER = 'companion';

export const COMPANION_STATES = ['locked', 'in_use', 'foreground_app'] as const;
export type CompanionStateKey = (typeof COMPANION_STATES)[number];

const YES_NO = [
  { value: 'true', name: { en: 'Yes', de: 'Ja' } },
  { value: 'false', name: { en: 'No', de: 'Nein' } },
];

const STATES: Record<CompanionStateKey, Omit<DeviceState, 'key'>> = {
  locked: { name: { en: 'Locked', de: 'Gesperrt' }, type: 'boolean', options: YES_NO },
  in_use: { name: { en: 'In use', de: 'In Benutzung' }, type: 'boolean', options: YES_NO },
  foreground_app: { name: { en: 'App in the foreground', de: 'App im Vordergrund' }, type: 'text' },
};

const USB_FILTERS: DeviceEvent['filters'] = [
  { key: 'vendorId', name: { en: 'Vendor ID (decimal)', de: 'Hersteller-ID (dezimal)' }, type: 'number' },
  { key: 'productId', name: { en: 'Product ID (decimal)', de: 'Produkt-ID (dezimal)' }, type: 'number' },
];

const EVENTS: DeviceEvent[] = [
  { key: 'idle', name: { en: 'Became idle', de: 'Nicht mehr in Benutzung' } },
  { key: 'active', name: { en: 'Became active', de: 'Wieder in Benutzung' } },
  { key: 'foreground_app_changed', name: { en: 'App in the foreground changed', de: 'App im Vordergrund gewechselt' } },
  {
    key: 'usb_device_connected',
    name: { en: 'USB device connected', de: 'USB-Gerät angeschlossen' },
    filters: USB_FILTERS,
  },
  {
    key: 'usb_device_disconnected',
    name: { en: 'USB device disconnected', de: 'USB-Gerät getrennt' },
    filters: USB_FILTERS,
  },
];

/** The PC answers nothing: that the message was handed over is all anybody knows. */
const action = (key: string, name: DeviceText): DeviceAction => ({ key, name, timeoutSeconds: 10, confirms: false });

const PART: DevicePart = {
  key: MAIN_DEVICE_PART,
  name: { en: 'PC', de: 'PC' },
  states: COMPANION_STATES.map((key) => ({ key, ...STATES[key] })),
  events: EVENTS,
  actions: [action('lock', { en: 'Lock', de: 'Sperren' }), action('unlock', { en: 'Unlock', de: 'Entsperren' })],
};

export const companionDescription = (
  { id, name }: { id: number; name: string },
  health: DeviceHealth,
): DeviceDescription => ({
  id: String(id),
  name,
  type: 'computer',
  parts: [PART],
  health,
  link: '/devices/companion',
});
