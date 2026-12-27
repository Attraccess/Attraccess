// How the parts, states, actions and events of a Shelly are called.
import type { DeviceAction, DeviceEvent, DeviceOption, DeviceState, DeviceText } from '@attraccess/plugins-backend-sdk';
import type { ActionKey, ComponentRef, EventKey, StateKey } from '../state/component';

const text = (en: string, de: string): DeviceText => ({ en, de });

const KINDS: Record<string, DeviceText> = {
  switch: text('Switch', 'Schalter'),
  light: text('Light', 'Licht'),
  rgb: text('RGB light', 'RGB-Licht'),
  rgbw: text('RGBW light', 'RGBW-Licht'),
  cct: text('CCT light', 'CCT-Licht'),
  rgbcct: text('RGBCCT light', 'RGBCCT-Licht'),
  cover: text('Cover', 'Rollladen'),
  input: text('Input', 'Eingang'),
  pm1: text('Power meter', 'Leistungsmesser'),
  meter: text('Power meter', 'Leistungsmesser'),
  em1: text('Energy meter', 'Energiemesser'),
  emeter: text('Energy meter', 'Energiemesser'),
  em: text('Three-phase meter', 'Dreiphasenzähler'),
  temperature: text('Temperature sensor', 'Temperatursensor'),
};

/** The numbers are the device's own, which start at 0. */
export function partName({ kind, id }: ComponentRef): DeviceText {
  if (kind === 'device') return text('Device', 'Gerät');
  const phase = /^em-([abc])$/.exec(kind)?.[1].toUpperCase();
  const name = KINDS[phase ? 'em' : kind] ?? text(kind, kind);
  const [en, de] = phase ? [`, phase ${phase}`, `, Phase ${phase}`] : ['', ''];
  return text(`${name.en} ${id}${en}`, `${name.de} ${id}${de}`);
}

const ON_OFF: DeviceOption[] = [
  { value: 'true', name: text('On', 'Ein') },
  { value: 'false', name: text('Off', 'Aus') },
];
const COVER_STATES: DeviceOption[] = [
  { value: 'open', name: text('Open', 'Offen') },
  { value: 'closed', name: text('Closed', 'Geschlossen') },
  { value: 'opening', name: text('Opening', 'Öffnet') },
  { value: 'closing', name: text('Closing', 'Schließt') },
  { value: 'stopped', name: text('Stopped', 'Angehalten') },
  { value: 'calibrating', name: text('Calibrating', 'Kalibriert') },
];

const STATES: Record<StateKey, Omit<DeviceState, 'key'>> = {
  on: { name: text('State', 'Zustand'), type: 'boolean', options: ON_OFF },
  state: { name: text('State', 'Zustand'), type: 'enum', options: COVER_STATES },
  position: {
    name: text('Position (0 % closed, 100 % open)', 'Position (0 % geschlossen, 100 % offen)'),
    type: 'number',
    unit: '%',
    min: 0,
    max: 100,
  },
  brightness: { name: text('Brightness', 'Helligkeit'), type: 'number', unit: '%', min: 0, max: 100 },
  power: { name: text('Power', 'Leistung'), type: 'number', unit: 'W' },
  energy: { name: text('Energy counter', 'Energiezähler'), type: 'number', unit: 'kWh', cumulative: true },
  voltage: { name: text('Voltage', 'Spannung'), type: 'number', unit: 'V' },
  current: { name: text('Current', 'Strom'), type: 'number', unit: 'A' },
  temperature: { name: text('Temperature', 'Temperatur'), type: 'number', unit: '°C' },
};
export const describeState = (key: StateKey): DeviceState => ({ key, ...STATES[key], readable: true });

const PERCENT = { type: 'number', min: 0, max: 100, step: 1, unit: '%', required: true } as const;
const ACTIONS: Record<ActionKey, Pick<DeviceAction, 'name' | 'arguments' | 'sets'>> = {
  on: { name: text('Turn on', 'Einschalten'), sets: [{ state: 'on', value: true }] },
  off: { name: text('Turn off', 'Ausschalten'), sets: [{ state: 'on', value: false }] },
  toggle: { name: text('Toggle', 'Umschalten') },
  brightness: {
    name: text('Set brightness', 'Helligkeit einstellen'),
    arguments: [
      {
        ...PERCENT,
        key: 'brightness',
        name: text('Brightness', 'Helligkeit'),
        description: text(
          'A light that is off stays off and uses the brightness when it is turned on.',
          'Ein ausgeschaltetes Licht bleibt aus und nutzt die Helligkeit beim Einschalten.',
        ),
        min: 1,
        control: 'slider',
      },
    ],
    sets: [{ state: 'brightness', argument: 'brightness' }],
  },
  open: { name: text('Open', 'Öffnen') },
  close: { name: text('Close', 'Schließen') },
  stop: { name: text('Stop', 'Anhalten') },
  position: {
    name: text('Move to position', 'Auf Position fahren'),
    arguments: [
      {
        ...PERCENT,
        key: 'position',
        name: text('Position', 'Position'),
        description: text('0 % is closed, 100 % is open.', '0 % ist geschlossen, 100 % ist offen.'),
        control: 'position',
      },
    ],
  },
};
/** Connecting, checking who answers and the action itself each have a shorter limit of their own. */
const ACTION_TIMEOUT_SECONDS = 20;
export const describeAction = (key: ActionKey): DeviceAction => ({
  key,
  ...ACTIONS[key],
  timeoutSeconds: ACTION_TIMEOUT_SECONDS,
  confirms: true,
});

const EVENTS: Record<EventKey, DeviceText> = {
  short: text('Pressed briefly', 'Kurz gedrückt'),
  double: text('Pressed twice', 'Doppelt gedrückt'),
  triple: text('Pressed three times', 'Dreifach gedrückt'),
  long: text('Pressed long', 'Lang gedrückt'),
};
export const describeEvent = (key: EventKey): DeviceEvent => ({ key, name: EVENTS[key] });
