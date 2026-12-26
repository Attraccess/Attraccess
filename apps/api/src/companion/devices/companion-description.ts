import type { CompanionDeviceRecord } from '@attraccess/application-models';
import {
  MAIN_DEVICE_PART,
  type DeviceAction,
  type DeviceAttention,
  type DeviceDescription,
  type DeviceEvent,
  type DeviceHealth,
  type DevicePart,
  type DeviceState,
  type DeviceText,
} from '@attraccess/plugins-backend-sdk';

import { isIpad } from '../ipad';

export { COMPANION_PROVIDER } from '../../devices/core-providers';

export const IPAD_APP_CLOSED = 'ipad_app_closed';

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

const action = (key: string, name: DeviceText, confirms: boolean): DeviceAction => ({
  key,
  name,
  timeoutSeconds: 10,
  confirms,
});
const actions = ({ confirms }: { confirms: boolean }) => [
  action('lock', { en: 'Lock', de: 'Sperren' }, confirms),
  action('unlock', { en: 'Unlock', de: 'Entsperren' }, confirms),
];

const PART: DevicePart = {
  key: MAIN_DEVICE_PART,
  name: { en: 'PC', de: 'PC' },
  states: COMPANION_STATES.map((key) => ({ key, ...STATES[key] })),
  events: EVENTS,
  // It answers nothing: that the message was handed over is all anybody knows.
  actions: actions({ confirms: false }),
};

/** iPadOS lets no app see what else happens on the iPad; the lock is all there is, and the app says how it went. */
const IPAD_PART: DevicePart = {
  key: MAIN_DEVICE_PART,
  name: { en: 'iPad', de: 'iPad' },
  states: [{ key: 'locked', ...STATES.locked }],
  events: [],
  actions: actions({ confirms: true }),
};

const CANNOT_LOCK: DeviceAttention = {
  key: 'ipad_cannot_lock',
  severity: 'danger',
  text: {
    en: 'iPadOS does not let the app lock this iPad. Check that the iPad is supervised and that its profile allows the app to lock it.',
    de: 'iPadOS lässt die App dieses iPad nicht sperren. Prüfen Sie, ob das iPad betreut ist und ob sein Profil der App das Sperren erlaubt.',
  },
};

export const statesOf = (platform: string | null): readonly CompanionStateKey[] =>
  isIpad(platform) ? ['locked'] : COMPANION_STATES;

/** What a device page needs to know of a registered PC or iPad. */
export type CompanionIdentity = Pick<CompanionDeviceRecord, 'id' | 'name' | 'platform' | 'canLock'>;

export const companionDescription = (
  { id, name, platform, canLock }: CompanionIdentity,
  health: DeviceHealth,
): DeviceDescription => ({
  id: String(id),
  name,
  ...(isIpad(platform) ? { kind: 'iPad' } : {}),
  parts: [isIpad(platform) ? IPAD_PART : PART],
  health,
  removable: true,
  renamable: true,
  ...(isIpad(platform) && canLock === false ? { attention: [CANNOT_LOCK] } : {}),
});
