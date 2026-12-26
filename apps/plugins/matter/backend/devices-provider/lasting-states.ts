// Which commands set a state that lasts, so Attraccess may give them again after the device was away. Everything else is
// left out on purpose: a toggle, a door lock, a valve and a cover must never act by themselves.
import type { DeviceAction, DeviceStateEffect } from '@attraccess/plugins-backend-sdk';
import { COLOR_INPUT } from '../../shared/profiles';

/** No value of the light: what it reports as its colour cannot be compared with the one that was picked. */
const COLOR = 'colorLight.color';
const COLOR_TEMPERATURE = 'colorLight.colorTemperature';

/** A light shows a colour or a white tone, never both. */
const PICKED_COLOR: readonly DeviceStateEffect[] = [
  { state: COLOR, argument: COLOR_INPUT },
  { state: COLOR_TEMPERATURE, value: null },
];

const LASTING: Readonly<Record<string, readonly DeviceStateEffect[]>> = {
  'onOff.on': [{ state: 'onOff.on', value: true }],
  'onOff.off': [{ state: 'onOff.on', value: false }],
  // It also switches the light on, and off with level 0.
  'dimmable.moveToLevelWithOnOff': [
    { state: 'dimmable.level', argument: 'level' },
    { state: 'onOff.on', argument: 'level' },
  ],
  'colorLight.moveToColorTemperature': [
    { state: COLOR_TEMPERATURE, argument: 'colorTemperatureMireds' },
    { state: COLOR, value: null },
  ],
  'colorLight.moveToHueAndSaturation': PICKED_COLOR,
  'colorLight.moveToColor': PICKED_COLOR,
  // The device sets the speed that belongs to a mode by itself, and the other way round.
  'fan.setMode': [
    { state: 'fan.mode', argument: 'mode' },
    { state: 'fan.speedSetting', value: null },
  ],
  'fan.setSpeed': [
    { state: 'fan.speedSetting', argument: 'percent' },
    { state: 'fan.mode', value: null },
  ],
};

export const lastingStates = (actionKey: string): Pick<DeviceAction, 'sets'> =>
  Object.hasOwn(LASTING, actionKey) ? { sets: LASTING[actionKey] } : {};
