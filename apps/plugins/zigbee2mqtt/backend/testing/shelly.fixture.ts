// What Zigbee2MQTT 2.14 publishes as `definition.exposes` for Shelly's Zigbee relays, without the descriptions.
type Expose = Record<string, unknown>;

const value = (type: string, name: string, label: string, access: number, more: Expose = {}): Expose => ({
  name,
  label,
  access,
  type,
  property: more['endpoint'] ? `${name}_${String(more['endpoint'])}` : name,
  ...more,
});
const measured = (name: string, label: string, unit: string, endpoint?: string) =>
  value('numeric', name, label, 5, { unit, ...(endpoint ? { endpoint } : {}) });

const action = (inputs: number[]) =>
  value('enum', 'action', 'Action', 1, {
    category: 'diagnostic',
    values: inputs.flatMap((input) =>
      ['on', 'off', 'toggle', 'single', 'double', 'triple', 'hold'].map((kind) => `input_${input}_${kind}`),
    ),
  });
const switchType = (endpoint: string) =>
  value('enum', 'switch_type', 'Switch type', 7, { endpoint, category: 'config', values: ['toggle', 'momentary'] });
const relay = (endpoint?: string): Expose => ({
  type: 'switch',
  ...(endpoint ? { endpoint } : {}),
  features: [
    value('binary', 'state', 'State', 7, {
      value_on: 'ON',
      value_off: 'OFF',
      value_toggle: 'TOGGLE',
      ...(endpoint ? { endpoint } : {}),
    }),
  ],
});
const percent = (name: string, label: string) =>
  value('numeric', name, label, 7, { unit: '%', value_max: 100, value_min: 0 });

const NETWORK = [
  value('text', 'wifi_status', 'Wi-Fi status', 5, { category: 'diagnostic' }),
  value('text', 'ip_address', 'IP address', 5, { category: 'diagnostic' }),
  value('binary', 'dhcp_enabled', 'DHCP enabled', 5, { category: 'diagnostic', value_on: true, value_off: false }),
  value('composite', 'wifi_config', 'Wi-Fi Configuration', 7, {
    category: 'config',
    features: [
      value('binary', 'enabled', 'Wi-Fi enabled', 3, { value_on: true, value_off: false }),
      value('text', 'ssid', 'Network', 3),
      value('text', 'password', 'Password', 2),
      value('text', 'static_ip', 'IPv4 address', 3),
      value('text', 'net_mask', 'Network mask', 3),
      value('text', 'gateway', 'Gateway', 3),
      value('text', 'name_server', 'DNS', 3),
    ],
  }),
  value('enum', 'identify', 'Identify', 2, { category: 'config', values: ['identify'] }),
];

export const SHELLY_EXPOSES = {
  'S4SW-001P8EU': [
    action([1]),
    switchType('sw1'),
    relay(),
    measured('power', 'Power', 'W'),
    measured('voltage', 'Voltage', 'V'),
    measured('ac_frequency', 'AC frequency', 'Hz'),
    measured('current', 'Current', 'A'),
    measured('energy', 'Energy', 'kWh'),
    measured('produced_energy', 'Produced energy', 'kWh'),
    ...NETWORK,
  ],
  'S4SW-002P16EU-SWITCH': [
    action([1, 2]),
    switchType('sw1'),
    switchType('sw2'),
    relay('l1'),
    relay('l2'),
    ...[
      ['power', 'Power', 'W'],
      ['voltage', 'Voltage', 'V'],
      ['ac_frequency', 'AC frequency', 'Hz'],
      ['current', 'Current', 'A'],
      ['energy', 'Energy', 'kWh'],
      ['produced_energy', 'Produced energy', 'kWh'],
    ].flatMap(([name, label, unit]) => ['l1', 'l2'].map((endpoint) => measured(name, label, unit, endpoint))),
    ...NETWORK,
  ],
  'S4SW-002P16EU-COVER': [
    action([1, 2]),
    switchType('sw1'),
    switchType('sw2'),
    {
      type: 'cover',
      features: [
        value('enum', 'state', 'State', 3, { values: ['OPEN', 'CLOSE', 'STOP'] }),
        percent('position', 'Position'),
        percent('tilt', 'Tilt'),
      ],
    },
    ...NETWORK,
  ],
} satisfies Record<string, Expose[]>;
