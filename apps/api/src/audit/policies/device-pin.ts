// What people do with the PIN of a Companion PC or iPad. Never the PIN itself, its length or its hash.

type Check = (value: unknown) => boolean;

/** What the app on a PC or iPad reports. */
export const DEVICE_PIN_EVENTS = [
  'pin_entered',
  'pin_opened',
  'pin_handed_back',
  'pin_changed',
  'set_up_again',
  'pin_quit',
] as const;
export type DevicePinEvent = (typeof DEVICE_PIN_EVENTS)[number];

/** PCs only: what the PIN was entered for. */
export const DEVICE_PIN_PURPOSES = ['settings', 'override', 'quit'] as const;
export type DevicePinPurpose = (typeof DEVICE_PIN_PURPOSES)[number];

export type DevicePinAuditAction = `device.${DevicePinEvent | 'pin_photos_updated'}`;

/** Nobody signs in to enter a PIN, so these have no user. The choice of photos has one when it is made in the web app. */
export const DEVICE_PIN_SYSTEM_ACTIONS: readonly DevicePinAuditAction[] = [
  ...DEVICE_PIN_EVENTS.map((event) => `device.${event}` as const),
  'device.pin_photos_updated',
];

export const PHOTO_CHOICES = ['not_chosen', 'yes', 'no'] as const;

const time: Check = (value) => typeof value === 'string' && /^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d\.\d{3}Z$/.test(value);
const oneOf =
  (values: readonly string[]): Check =>
  (value) =>
    typeof value === 'string' && values.includes(value);

/** The checks come from the policy these rules belong to. */
export function devicePinRules({ text, positive }: Record<'text' | 'positive', Check>) {
  const device = { provider: text, deviceId: text, deviceName: text };
  const reported = {
    ...device,
    /** When it happened. The entry itself has the time it arrived. */
    happenedAt: time,
    /** Entries before this one that the device had to give up, because too many waited. */
    entriesLost: positive,
  };
  const tried = { ...reported, purpose: oneOf(DEVICE_PIN_PURPOSES), wrongTries: positive };
  const rules: Record<DevicePinAuditAction, { subject: 'device'; fields: Record<string, Check> }> = {
    'device.pin_entered': { subject: 'device', fields: tried },
    'device.pin_opened': { subject: 'device', fields: reported },
    'device.pin_handed_back': { subject: 'device', fields: reported },
    'device.pin_changed': { subject: 'device', fields: reported },
    'device.set_up_again': { subject: 'device', fields: reported },
    'device.pin_quit': { subject: 'device', fields: reported },
    'device.pin_photos_updated': {
      subject: 'device',
      fields: { ...device, 'before.pinPhotos': oneOf(PHOTO_CHOICES), 'after.pinPhotos': oneOf(PHOTO_CHOICES) },
    },
  };
  return rules;
}
