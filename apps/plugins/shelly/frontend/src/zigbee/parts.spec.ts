import { describe, expect, it } from 'vitest';
import { partsFor } from './parts';

const parts = (actions: Record<string, string>) =>
  Object.entries(actions).map(([key, names]) => ({
    key,
    states: [],
    actions: names
      .split(' ')
      .filter(Boolean)
      .map((name) => ({ key: name })),
  }));
const shelly = (...keys: string[]) => parts(Object.fromEntries(keys.map((key) => [key, 'on off'])));

const RELAY = 'on off toggle';
const SOCKET = `${RELAY} power_on_behavior`;
const DIMMER = `${RELAY} brightness effect power_on_behavior identify`;
const INPUT = 'switch_type momentary_toggle_binding';

// The parts the Zigbee2MQTT plugin makes of what Zigbee2MQTT says about each model: the settings of an input are actions
// too, and an output sits on the main part or on an endpoint of its own.
describe('partsFor maps the outputs of a real device', () => {
  it.each([
    ['S4SW-001X8EU', ['switch:0'], { main: `${RELAY} identify`, sw1: 'switch_type' }, { 'switch:0': 'main' }],
    ['S4SW-001P8EU', ['switch:0'], { main: `${RELAY} identify`, sw1: 'switch_type' }, { 'switch:0': 'main' }],
    ['S4SW-0A1X1EUL', ['switch:0'], { main: `${RELAY} identify`, sw1: INPUT, sw2: INPUT }, { 'switch:0': 'main' }],
    [
      'S4SW-002P16EU as switches',
      ['switch:0', 'switch:1'],
      { main: 'identify', l1: RELAY, l2: RELAY, sw1: 'switch_type', sw2: 'switch_type' },
      { 'switch:0': 'l1', 'switch:1': 'l2' },
    ],
    [
      'S4SW-002P16EU as a cover',
      ['cover:0'],
      { main: 'open close stop position tilt identify', sw1: 'switch_type', sw2: 'switch_type' },
      { 'cover:0': 'main' },
    ],
    ['S4PL-00116US', ['switch:0'], { main: `${RELAY} identify` }, { 'switch:0': 'main' }],
    [
      'S4PL-00416EU',
      ['switch:3', 'switch:1', 'switch:0', 'switch:2'],
      { main: 'led_mode led_power_brightness identify', 1: SOCKET, 2: SOCKET, 3: SOCKET, 4: SOCKET },
      { 'switch:0': '1', 'switch:1': '2', 'switch:2': '3', 'switch:3': '4' },
    ],
    ['S4DM-0A101WWL', ['light:0'], { main: DIMMER }, { 'light:0': 'main' }],
    ['S4DM-0010WW', ['light:0'], { main: DIMMER }, { 'light:0': 'main' }],
    // Its meters are read only and stay unmapped.
    ['S4EM-002CXCEU', ['switch:0'], { main: 'identify', 1: RELAY, 2: '', 3: '' }, { 'switch:0': '1' }],
  ])('%s', (_model, outputs, zigbee, expected) => {
    expect(partsFor(shelly(...outputs), parts(zigbee))).toEqual(expected);
  });

  it('S4SN-0A24X, which has inputs only', () => {
    expect(partsFor(parts({ 'input:0': '' }), parts({ main: 'identify', sw1: INPUT, sw2: INPUT }))).toEqual({});
  });
});

describe('partsFor maps nothing', () => {
  it('when the numbers of outputs differ', () => {
    expect(partsFor(shelly('switch:0', 'switch:1'), parts({ main: RELAY }))).toEqual({});
    expect(partsFor(shelly('cover:0'), parts({ l1: RELAY, l2: RELAY }))).toEqual({});
  });

  it('when one of several outputs is the main part, which has no number', () => {
    expect(partsFor(shelly('switch:0', 'switch:1'), parts({ main: RELAY, l2: RELAY }))).toEqual({});
  });
});
