// `definition.exposes` as Zigbee2MQTT 2.x publishes them, for the kinds of devices a workshop uses.
import { SHELLY_EXPOSES } from './shelly.fixture';

type Expose = Record<string, unknown>;

const ALL = 7;
const STATE = 1;
const STATE_SET = 3;
const STATE_GET = 5;
const SET = 2;

const leaf = (type: string, name: string, access: number, more: Expose = {}): Expose => ({
  type,
  name,
  label: name,
  property: more['endpoint'] ? `${name}_${String(more['endpoint'])}` : name,
  access,
  ...more,
});
const binary = (name: string, access: number, on: unknown, off: unknown, more: Expose = {}) =>
  leaf('binary', name, access, { value_on: on, value_off: off, ...more });
const numeric = (name: string, access: number, unit?: string, more: Expose = {}) =>
  leaf('numeric', name, access, { ...(unit ? { unit } : {}), ...more });
const choice = (name: string, access: number, values: string[], more: Expose = {}) =>
  leaf('enum', name, access, { values, ...more });
const switchState = (endpoint?: string) =>
  binary('state', ALL, 'ON', 'OFF', { value_toggle: 'TOGGLE', ...(endpoint ? { endpoint } : {}) });
const switchOf = (endpoint?: string): Expose => ({
  type: 'switch',
  ...(endpoint ? { endpoint } : {}),
  features: [switchState(endpoint)],
});

const linkquality = numeric('linkquality', STATE, 'lqi', { category: 'diagnostic' });

export const EXPOSES = {
  plug: [
    switchOf(),
    numeric('power', STATE_GET, 'W'),
    numeric('current', STATE_GET, 'A'),
    numeric('voltage', STATE_GET, 'V'),
    numeric('energy', STATE_GET, 'kWh'),
    linkquality,
  ],
  doubleSwitch: [switchOf('l1'), switchOf('l2'), linkquality],
  colorLight: [
    {
      type: 'light',
      features: [
        switchState(),
        numeric('brightness', ALL, undefined, { value_min: 0, value_max: 254 }),
        numeric('color_temp', ALL, 'mired', { value_min: 153, value_max: 500 }),
        {
          type: 'composite',
          name: 'color_xy',
          property: 'color',
          access: ALL,
          features: [numeric('x', ALL), numeric('y', ALL)],
        },
      ],
    },
    linkquality,
  ],
  cover: [
    {
      type: 'cover',
      features: [
        choice('state', STATE_SET, ['OPEN', 'CLOSE', 'STOP']),
        numeric('position', ALL, '%', { value_min: 0, value_max: 100 }),
      ],
    },
  ],
  lock: [
    {
      type: 'lock',
      features: [
        binary('state', ALL, 'LOCK', 'UNLOCK'),
        choice('lock_state', STATE, ['not_fully_locked', 'locked', 'unlocked']),
      ],
    },
    {
      type: 'composite',
      name: 'pin_code',
      property: 'pin_code',
      access: ALL,
      features: [numeric('user', SET), numeric('pin_code', SET)],
    },
    numeric('battery', STATE, '%'),
  ],
  climate: [
    {
      type: 'climate',
      features: [
        numeric('local_temperature', STATE_GET, '°C'),
        numeric('occupied_heating_setpoint', ALL, '°C', { value_min: 5, value_max: 30, value_step: 0.5 }),
        choice('system_mode', ALL, ['off', 'heat', 'auto']),
      ],
    },
  ],
  contact: [binary('contact', STATE, false, true), binary('battery_low', STATE, true, false)],
  motion: [
    binary('occupancy', STATE, true, false),
    numeric('illuminance', STATE, 'lx'),
    numeric('battery', STATE, '%'),
  ],
  button: [choice('action', STATE, ['single', 'double', 'hold']), numeric('battery', STATE, '%')],
  /** A ceiling fan with a lamp: both are called `state`, and the fan cannot be toggled. */
  fanWithLight: [
    {
      type: 'light',
      features: [switchState(), numeric('brightness', ALL, undefined, { value_min: 0, value_max: 254 })],
    },
    {
      type: 'fan',
      features: [
        binary('state', ALL, 'ON', 'OFF', { label: 'State', property: 'fan_state' }),
        choice('mode', ALL, ['off', 'low', 'medium', 'high', 'on'], { label: 'Mode', property: 'fan_mode' }),
      ],
    },
  ],
  thermostat: [
    {
      type: 'switch',
      features: [
        binary('state', STATE_SET, 'ON', 'OFF', {
          label: 'State',
          property: 'window_detection',
          value_toggle: 'TOGGLE',
        }),
      ],
    },
    {
      type: 'switch',
      features: [
        binary('state', STATE_SET, 'ON', 'OFF', {
          label: 'State',
          property: 'valve_detection',
          value_toggle: 'TOGGLE',
        }),
      ],
    },
  ],
  ...SHELLY_EXPOSES,
} satisfies Record<string, Expose[]>;

interface FakeDeviceOptions {
  powerSource?: string;
  model?: string;
  vendor?: string;
  ota?: boolean;
}

export function fakeDevice(ieee: string, name: string, exposes: readonly Expose[], options: FakeDeviceOptions = {}) {
  return {
    ieee_address: ieee,
    friendly_name: name,
    type: 'Router',
    supported: true,
    disabled: false,
    interview_state: 'SUCCESSFUL',
    power_source: options.powerSource ?? 'Mains (single phase)',
    network_address: 4711,
    model_id: options.model ?? 'M1',
    manufacturer: options.vendor ?? 'Acme',
    definition: {
      model: options.model ?? 'M1',
      vendor: options.vendor ?? 'Acme',
      description: 'A device',
      supports_ota: options.ota ?? false,
      exposes,
    },
    endpoints: { '1': { name: 'l1' }, '2': { name: 'l2' } },
  };
}
