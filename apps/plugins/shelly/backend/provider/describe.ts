// A registered Shelly as the device nodes, the Devices page and the resource page see it.
import type {
  DeviceAttention,
  DeviceDescription,
  DeviceHealth,
  DevicePart,
  DeviceStateReading,
  DeviceType,
} from '@attraccess/plugins-backend-sdk';
import { deviceReading, unavailableReading } from '@attraccess/plugins-backend-sdk';
import type { IdentifiedDevice } from '../devices/registry/service';
import type { ShellyDevice } from '../devices/registry/storage';
import { componentKey, type ComponentReading, type ShellyComponent, type StateKey } from '../state/component';
import type { ReadValue } from '../state/convert';
import { describeAction, describeEvent, describeState, partName } from './texts';

const describePart = (component: ShellyComponent): DevicePart => ({
  key: componentKey(component),
  name: partName(component),
  ...(component.kind === 'device' ? { secondary: true } : {}),
  states: component.states.map(describeState),
  events: component.events.map(describeEvent),
  actions: component.actions.map(describeAction),
});

/** What the device mostly is, by the first of these kinds it has. */
const TYPES: readonly (readonly [pattern: RegExp, type: DeviceType])[] = [
  [/^cover$/, 'cover'],
  [/^(light|rgb|rgbw|cct|rgbcct)$/, 'light'],
  [/^switch$/, 'plug'],
  [/^(pm1|em.*|meter)$/, 'meter'],
  [/^input$/, 'button'],
  [/^temperature$/, 'sensor'],
];

const typeOf = (components: readonly ShellyComponent[]): DeviceType =>
  TYPES.find(([pattern]) => components.some(({ kind }) => pattern.test(kind)))?.[1] ?? 'other';

/** The Settings section of the device page where the admin password is stored. */
const passwordSection = (hardwareId: string) => `/devices/shelly/${hardwareId}/settings`;

function attentionOf({ authState, adminPasswordState }: ShellyDevice, hardwareId: string): DeviceAttention[] {
  if (authState !== 'required' || adminPasswordState === 'stored') return [];
  return adminPasswordState === 'rejected'
    ? [
        {
          key: 'password_rejected',
          severity: 'danger',
          text: {
            en: 'The device rejected the stored admin password. Store the current one in the device settings.',
            de: 'Das Gerät hat das gespeicherte Admin-Passwort abgelehnt. Speichern Sie das aktuelle in den Geräteeinstellungen.',
          },
          link: passwordSection(hardwareId),
        },
      ]
    : [
        {
          key: 'password_missing',
          severity: 'warning',
          text: {
            en: 'The device is protected. Store its admin password in the device settings.',
            de: 'Das Gerät ist geschützt. Speichern Sie sein Admin-Passwort in den Geräteeinstellungen.',
          },
          link: passwordSection(hardwareId),
        },
      ];
}

export function describeDevice(device: IdentifiedDevice, health: DeviceHealth): DeviceDescription {
  return {
    id: device.hardwareId,
    name: device.name,
    type: typeOf(device.components),
    model: device.model ? `Shelly ${device.model}` : 'Shelly',
    parts: device.components.map(describePart),
    health,
    removable: true,
    attention: attentionOf(device, device.hardwareId),
  };
}

export const toReading = ({ value, reason }: ReadValue, state: StateKey, observedAt: string) => {
  const unit = describeState(state).unit ?? null;
  return value === null ? unavailableReading(reason, null, { unit }) : deviceReading(value, { unit, observedAt });
};

export const readingsOf = (components: readonly ComponentReading[], observedAt: string): DeviceStateReading[] =>
  components.flatMap((component) =>
    Object.entries(component.values).map(([key, value]) => ({
      part: componentKey(component),
      state: key,
      reading: toReading(value, key as StateKey, observedAt),
    })),
  );
