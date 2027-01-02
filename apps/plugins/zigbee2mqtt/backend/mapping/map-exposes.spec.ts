import { EXPOSES } from '../testing/devices.fixture';
import { mapExposes } from './map-exposes';

const summary = (exposes: readonly Record<string, unknown>[]) =>
  mapExposes(exposes).parts.map((part) => ({
    part: part.key,
    states: part.states.map((state) => state.key),
    actions: part.actions.map((action) => action.key),
    events: part.events.map((event) => event.key),
  }));
const run = (exposes: readonly Record<string, unknown>[], key: string, args: Record<string, never | unknown> = {}) =>
  mapExposes(exposes)
    .actions.find((entry) => entry.action.key === key)
    ?.command(args as never);

describe('what a device can do, from its exposes', () => {
  it.each([
    [
      'plug',
      [
        {
          part: 'main',
          states: ['on', 'power', 'current', 'voltage', 'energy', 'linkquality'],
          actions: ['on', 'off', 'toggle'],
          events: [],
        },
      ],
    ],
    [
      'doubleSwitch',
      [
        { part: 'main', states: ['linkquality'], actions: [], events: [] },
        { part: 'l1', states: ['on'], actions: ['on', 'off', 'toggle'], events: [] },
        { part: 'l2', states: ['on'], actions: ['on', 'off', 'toggle'], events: [] },
      ],
    ],
    [
      'colorLight',
      [
        {
          part: 'main',
          states: ['on', 'brightness', 'color_temp', 'linkquality'],
          actions: ['on', 'off', 'toggle', 'brightness', 'color_temp', 'color'],
          events: [],
        },
      ],
    ],
    [
      'cover',
      [{ part: 'main', states: ['state', 'position'], actions: ['open', 'close', 'stop', 'position'], events: [] }],
    ],
    [
      'fanWithLight',
      [
        {
          part: 'main',
          states: ['on', 'brightness', 'fan_state', 'mode'],
          actions: ['on', 'off', 'toggle', 'brightness', 'fan_state_on', 'fan_state_off', 'mode'],
          events: [],
        },
      ],
    ],
    [
      'thermostat',
      [
        {
          part: 'main',
          states: ['window_detection', 'valve_detection'],
          actions: ['window_detection', 'valve_detection'].flatMap((key) => [
            `${key}_on`,
            `${key}_off`,
            `${key}_toggle`,
          ]),
          events: [],
        },
      ],
    ],
    [
      'S4SW-001P8EU',
      [
        {
          part: 'main',
          states: [
            ...['on', 'power', 'voltage', 'ac_frequency', 'current', 'energy', 'produced_energy'],
            ...['wifi_status', 'ip_address', 'dhcp_enabled'],
          ],
          actions: ['on', 'off', 'toggle', 'identify'],
          events: ['action'],
        },
        { part: 'sw1', states: ['switch_type'], actions: ['switch_type'], events: [] },
      ],
    ],
    [
      'S4SW-002P16EU-SWITCH',
      [
        {
          part: 'main',
          states: ['wifi_status', 'ip_address', 'dhcp_enabled'],
          actions: ['identify'],
          events: ['action'],
        },
        ...['l1', 'l2'].map((part) => ({
          part,
          states: ['on', 'power', 'voltage', 'ac_frequency', 'current', 'energy', 'produced_energy'],
          actions: ['on', 'off', 'toggle'],
          events: [],
        })),
        ...['sw1', 'sw2'].map((part) => ({ part, states: ['switch_type'], actions: ['switch_type'], events: [] })),
      ],
    ],
    [
      'S4SW-002P16EU-COVER',
      [
        {
          part: 'main',
          states: ['state', 'position', 'tilt', 'wifi_status', 'ip_address', 'dhcp_enabled'],
          actions: ['open', 'close', 'stop', 'position', 'tilt', 'identify'],
          events: ['action'],
        },
        ...['sw1', 'sw2'].map((part) => ({ part, states: ['switch_type'], actions: ['switch_type'], events: [] })),
      ],
    ],
    ['lock', [{ part: 'main', states: ['locked', 'lock_state', 'battery'], actions: ['lock', 'unlock'], events: [] }]],
    [
      'climate',
      [
        {
          part: 'main',
          states: ['local_temperature', 'occupied_heating_setpoint', 'system_mode'],
          actions: ['occupied_heating_setpoint', 'system_mode'],
          events: [],
        },
      ],
    ],
    ['contact', [{ part: 'main', states: ['contact', 'battery_low'], actions: [], events: [] }]],
    ['motion', [{ part: 'main', states: ['occupancy', 'illuminance', 'battery'], actions: [], events: [] }]],
    ['button', [{ part: 'main', states: ['battery'], actions: [], events: ['action'] }]],
  ] as const)('%s', (kind, parts) => {
    expect(summary(EXPOSES[kind])).toEqual(parts);
  });

  it('keeps the network settings and access codes of a device to itself', () => {
    expect(JSON.stringify(mapExposes(EXPOSES['S4SW-001P8EU']))).not.toMatch(/ssid|password|wifi_config/i);
    expect(JSON.stringify(mapExposes(EXPOSES.lock))).not.toMatch(/pin_code/);
  });

  it('writes what Zigbee2MQTT expects', () => {
    expect(run(EXPOSES.doubleSwitch, 'on')).toMatchObject({ payload: { state_l1: 'ON' } });
    expect(run(EXPOSES.colorLight, 'brightness', { brightness: 50 })).toMatchObject({ payload: { brightness: 127 } });
    expect(run(EXPOSES.colorLight, 'color_temp', { color_temp: 4000 })).toMatchObject({
      payload: { color_temp: 250 },
    });
    expect(run(EXPOSES.colorLight, 'color', { color: '#ff0000' })).toMatchObject({
      payload: { color: { hex: '#ff0000' } },
    });
    expect(run(EXPOSES.cover, 'position', { position: 40 })).toMatchObject({ payload: { position: 40 } });
    expect(run(EXPOSES.climate, 'system_mode', { system_mode: 'heat' })).toMatchObject({
      payload: { system_mode: 'heat' },
    });
  });

  it('says what stays after a switch or a light was set, and never for a toggle, a cover, a lock or anything else', () => {
    const lasting = (kind: keyof typeof EXPOSES) =>
      Object.fromEntries(
        mapExposes(EXPOSES[kind]).actions.flatMap(({ action }) => (action.sets ? [[action.key, action.sets]] : [])),
      );
    expect(lasting('plug')).toEqual({ on: [{ state: 'on', value: true }], off: [{ state: 'on', value: false }] });
    expect(lasting('colorLight')).toEqual({
      on: [{ state: 'on', value: true }],
      off: [{ state: 'on', value: false }],
      brightness: [
        { state: 'brightness', argument: 'brightness' },
        { state: 'on', value: true },
      ],
      color_temp: [
        { state: 'color_temp', argument: 'color_temp' },
        { state: 'color', value: null },
      ],
      color: [
        { state: 'color', argument: 'color' },
        { state: 'color_temp', value: null },
      ],
    });
    expect([lasting('cover'), lasting('lock')]).toEqual([{}, {}]);
    const all = (Object.keys(EXPOSES) as (keyof typeof EXPOSES)[]).flatMap((kind) => Object.keys(lasting(kind)));
    expect(all.filter((key) => /toggle|lock|open|close|position|identify/.test(key))).toEqual([]);
  });

  it('warns before moving a cover or a lock', () => {
    const guarded = (kind: 'cover' | 'lock') => mapExposes(EXPOSES[kind]).actions.every(({ action }) => action.guard);
    expect(guarded('cover')).toBe(true);
    expect(guarded('lock')).toBe(true);
  });

  it('reads booleans by the values of the device', () => {
    const contact = mapExposes(EXPOSES.contact).states[0];
    expect([contact.decode(false), contact.decode(true), contact.decode('closed')]).toEqual([true, false, null]);
    expect(mapExposes(EXPOSES.plug).states.find(({ state }) => state.key === 'energy')?.state.cumulative).toBe(true);
  });

  it('calls a contact closed when Zigbee2MQTT says it is', () => {
    const [contact] = mapExposes(EXPOSES.contact).states;
    const shown = (raw: boolean) =>
      contact.state.options?.find(({ value }) => value === String(contact.decode(raw)))?.name;
    expect(shown(true)).toEqual({ en: 'Closed', de: 'Geschlossen' });
    expect(shown(false)).toEqual({ en: 'Open', de: 'Offen' });
  });

  it('names what people read, and keeps explanations out of labels with a unit', () => {
    const [position] = mapExposes(EXPOSES.cover).actions.find(({ action }) => action.key === 'position')?.action
      .arguments ?? [undefined];
    expect(position).toMatchObject({
      name: { en: 'Position', de: 'Position' },
      description: { en: '0 % closed, 100 % open', de: '0 % geschlossen, 100 % offen' },
    });
    const [press] = mapExposes(EXPOSES.button).events;
    expect(press.event.filters?.[0].name).not.toEqual(press.event.name);
    expect(mapExposes(EXPOSES['S4SW-001P8EU']).states.map(({ state }) => state.name.de)).toEqual(
      expect.arrayContaining(['WLAN-Status', 'IP-Adresse']),
    );
    const lock = mapExposes(EXPOSES.lock).states.find(({ state }) => state.key === 'lock_state')?.state;
    expect(lock?.options?.map(({ value, name }) => [value, name.de])).toEqual([
      ['not_fully_locked', 'Nicht vollständig verriegelt'],
      ['locked', 'Verriegelt'],
      ['unlocked', 'Entriegelt'],
    ]);
    const mode = mapExposes(EXPOSES.climate).actions.find(({ action }) => action.key === 'system_mode')?.action;
    expect(mode?.arguments?.[0]).toMatchObject({
      options: [
        { value: 'off', name: { de: 'Aus' } },
        { value: 'heat', name: { de: 'Heizen' } },
        { value: 'auto', name: { de: 'Automatik' } },
      ],
    });
  });

  it('names the states of a switch in both languages', () => {
    expect(mapExposes(EXPOSES.plug).states.find(({ state }) => state.key === 'on')?.state.name).toEqual({
      en: 'State',
      de: 'Zustand',
    });
  });

  it('tells the fan from the lamp by its property, in names and on the wire', () => {
    const { states, actions } = mapExposes(EXPOSES.fanWithLight);
    expect(states.find(({ state }) => state.key === 'fan_state')?.state).toMatchObject({
      name: { en: 'Fan', de: 'Lüfter' },
      options: [{ name: { de: 'Ein' } }, { name: { de: 'Aus' } }],
    });
    expect(actions.find(({ action }) => action.key === 'fan_state_on')?.action.name).toEqual({
      en: 'Turn on: Fan',
      de: 'Lüfter einschalten',
    });
    expect(run(EXPOSES.fanWithLight, 'fan_state_on')).toMatchObject({ payload: { fan_state: 'ON' } });
    expect(run(EXPOSES.fanWithLight, 'on')).toMatchObject({ payload: { state: 'ON' } });
  });

  it('gives no two states or actions of a part the same key', () => {
    const number = (property: string) => ({ type: 'numeric', name: 'level', label: 'Level', property, access: 7 });
    const { parts, states, actions } = mapExposes([number('level'), number('boost_level'), number('boost_level')]);
    expect(states.map(({ state }) => [state.key, state.name.en])).toEqual([
      ['level', 'Level'],
      ['boost_level', 'Boost level'],
    ]);
    expect(actions.map(({ action }) => action.key)).toEqual(['level', 'boost_level']);
    expect(parts[0].actions).toHaveLength(2);
  });

  it('says in both languages whether a cover is open', () => {
    const state = mapExposes(EXPOSES.cover).states.find((entry) => entry.state.key === 'state')?.state;
    expect(state?.options?.map(({ value, name }) => [value, name.en, name.de])).toEqual([
      ['OPEN', 'Open', 'Offen'],
      ['CLOSE', 'Closed', 'Geschlossen'],
      ['STOP', 'Stopped', 'Angehalten'],
    ]);
  });

  it('bills from counters, not from numbers that start again', () => {
    const counts = (name: string, unit = 'kWh') =>
      mapExposes([{ type: 'numeric', name, property: name, access: 1, unit }]).states[0].state.cumulative === true;
    for (const name of [
      'energy',
      'energy_l1',
      'total_energy',
      'produced_energy_phase_a',
      'reactive_energy',
      'energy_t1',
    ]) {
      expect([name, counts(name)]).toEqual([name, true]);
    }
    for (const name of [
      'energy_today',
      'energy_yesterday',
      'energy_month',
      'energy_meter_now',
      'last_session_energy',
    ]) {
      expect([name, counts(name)]).toEqual([name, false]);
    }
    expect(counts('energy_l1', '%')).toBe(false);
  });

  it('takes a name of a device for nothing but a name', () => {
    const exposes = ['constructor', '__proto__', 'toString', 'hasOwnProperty'].flatMap((name) => [
      { type: 'binary', name, property: name, access: 7 },
      { type: 'enum', name: `e_${name}`, property: `e_${name}`, access: 7, values: [name] },
      { type: 'switch', features: [{ type: 'binary', name: 'state', property: name, access: 7 }] },
    ]);
    const { states, actions } = mapExposes(exposes);
    expect(states.length).toBeGreaterThan(0);
    for (const { name, options } of [...states.map(({ state }) => state), ...actions.map(({ action }) => action)] as {
      name: unknown;
      options?: { name: unknown }[];
    }[]) {
      for (const text of [name, ...(options ?? []).map((option) => option.name)]) {
        expect(text).toEqual({ en: expect.any(String), de: expect.any(String) });
      }
    }
  });

  it('leaves out what it cannot map', () => {
    const list = { type: 'list', name: 'schedule', property: 'schedule', access: 7 };
    expect(mapExposes([list, { type: 'numeric', access: 1 }]).parts).toEqual([]);
  });

  it('writes the settable fields of a composite in one action', () => {
    const exposes = [
      {
        type: 'composite',
        name: 'warning',
        property: 'warning',
        access: 2,
        features: [
          { type: 'numeric', name: 'level', property: 'level', access: 2, label: 'Level' },
          { type: 'numeric', name: 'duration', property: 'duration', access: 2 },
          { type: 'numeric', name: 'count', property: 'count', access: 1 },
        ],
      },
    ];
    const [{ action, command }] = mapExposes(exposes).actions;
    expect(action.arguments?.map(({ key }) => key)).toEqual(['level', 'duration']);
    expect(command({ level: 1 })).toMatchObject({ payload: { warning: { level: 1 } } });
    expect(command({})).toBe('argument_missing');
  });
});
