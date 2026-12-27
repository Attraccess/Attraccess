// An MQTT device somebody defined over the topics of a Zigbee device, moved to what this plugin really describes: what
// core suggests has to fit the keys of the mapping, and must never turn a flow into its opposite.
import { MqttDeviceDefinitionSchema } from '../../../../libs/application-models/src';
import { mqttDescriptionOf } from '../../../api/src/devices/custom/model/mqtt-description';
import { convertNode, type Replacement } from '../../../api/src/resources/flows/device-replacement/convert-node';
import type { KeyMatch, Matches } from '../../../api/src/resources/flows/device-replacement/matches';
import { suggestion } from '../../../api/src/resources/flows/device-replacement/suggest-matches';
import { mapExposes } from '../backend/mapping/map-exposes';
import { EXPOSES } from '../backend/testing/devices.fixture';

const at = 'zigbee2mqtt/Saw';
const read = (path: string, more: object = {}) => ({ key: path, name: path, path, source: { topic: at }, ...more });
const send = (key: string, payload: string, more: object = {}) => ({
  key,
  name: key,
  request: { topic: `${at}/set`, payload },
  ...more,
});

function moved(exposes: Parameters<typeof mapExposes>[0], given: object) {
  const definition = MqttDeviceDefinitionSchema.parse({ serverId: 1, ...given });
  const health = { state: 'reachable' as const, reason: null, since: null };
  const mqttAddress = { serverId: 1, topic: at };
  const to = { id: '0x1', name: 'Saw', health, mqttAddress, parts: mapExposes(exposes).parts };
  const from = { description: mqttDescriptionOf({ id: 'm1', name: 'Saw', definition }), definition };
  const suggest = (kind: keyof Matches, key: string) => suggestion(kind, key, from, to).match;
  const device = { provider: 'mqtt', deviceId: 'm1' };
  const convert = (type: string, kind: keyof Matches, key: string, data: object, chosen?: KeyMatch) => {
    const match = chosen ?? suggest(kind, key);
    const replacement: Replacement = {
      from: { ...from, device },
      to: { device: { provider: 'zigbee2mqtt', deviceId: '0x1' }, description: to },
      parts: {},
      matches: match && { [kind]: { [key]: match } },
    };
    return convertNode({ type, data: { ...device, ...data } }, replacement);
  };
  return {
    suggest,
    /** With `chosen`, as a person matched it; without, as suggested. */
    state: (key: string, more: object = {}, chosen?: KeyMatch) =>
      convert('input.device.state-changed', 'states', key, { part: 'main', state: key, ...more }, chosen),
    read: (key: string, more: object = {}) =>
      convert('processing.device.read-state', 'states', key, { part: 'main', state: key, ...more }),
    event: (key: string, chosen?: KeyMatch) =>
      convert('input.device.event', 'events', key, { part: 'main', event: key }, chosen),
    action: (key: string, more: object = {}, chosen?: KeyMatch) =>
      convert('output.device.control', 'actions', key, { parts: ['main'], action: key, ...more }, chosen),
  };
}
const refused = (code: string) => ({ conflict: { code } });

describe('an MQTT device that becomes a real Zigbee device', () => {
  it('keeps a plug', () => {
    const plug = moved(EXPOSES.plug, {
      states: [read('state', { type: 'boolean' }), read('power', { type: 'number', unit: 'W' })],
      actions: [send('start', '{"state": "ON"}'), send('stop', 'OFF')],
    });
    expect(plug.state('state', { startWhen: 'becomes', equals: 'true' })).toMatchObject({ data: { state: 'on' } });
    expect(plug.state('power')).toMatchObject({ data: { state: 'power', part: 'main' } });
    expect(plug.action('start')).toMatchObject({ data: { action: 'on', parts: ['main'] } });
    expect(plug.action('stop')).toMatchObject({ data: { action: 'off' } });
  });

  it('never swaps open and closed', () => {
    const contact = (more: object = {}) =>
      moved(EXPOSES.contact, { states: [read('contact', { type: 'boolean', ...more })] }).state('contact', {
        startWhen: 'becomes',
        equals: 'true',
      });
    // Read as Zigbee2MQTT sends it, true is closed; the plugin means open by it.
    expect(contact()).toMatchObject({ conflict: { code: 'state_differs' } });
    expect(contact({ onValue: 'true', offValue: 'false' })).toMatchObject({ conflict: { code: 'state_differs' } });
    // As Home Assistant announces a door.
    expect(contact({ onValue: 'false', offValue: 'true' })).toMatchObject({ data: { state: 'contact' } });
  });

  it('believes the message of an action, not its key', () => {
    const plug = moved(EXPOSES.plug, {
      actions: [send('on', '{"state": "OFF"}'), send('off', '{"state": "ON", "on_time": 300}')],
    });
    expect(plug.suggest('actions', 'on')).toEqual({ part: 'main', key: 'off' });
    // A plug that switches off again by itself is not the same as one that stays on.
    expect(plug.action('off')).toMatchObject({ conflict: { code: 'message_more' } });
  });

  it('finds the channels of a double switch', () => {
    const double = moved(EXPOSES.doubleSwitch, {
      states: [read('state_l2', { type: 'boolean' })],
      actions: [
        send('left', '{"state_l1": "ON"}'),
        send('right', 'ON', { request: { topic: `${at}/l2/set`, payload: 'ON' } }),
      ],
    });
    expect(double.state('state_l2')).toMatchObject({ data: { part: 'l2', state: 'on' } });
    expect(double.action('left')).toMatchObject({ data: { parts: ['l1'], action: 'on' } });
    expect(double.action('right')).toMatchObject({ data: { parts: ['l2'], action: 'on' } });
  });

  it('keeps one gesture of a button, whatever the MQTT device calls it', () => {
    const match = { path: 'action', value: 'double' };
    const button = moved(EXPOSES.button, {
      events: [
        { key: 'action', name: 'Button or gesture', topic: at, match },
        { key: 'twice', name: 'Twice', topic: at, match },
        { key: 'rare', name: 'Button or gesture', topic: at, match: { path: 'action', value: 'triple' } },
      ],
    });
    for (const key of ['action', 'twice'])
      expect(button.event(key)).toMatchObject({ data: { event: 'action', filter_action: 'double' } });
    // Nothing to suggest for what the button never says.
    expect(button.suggest('events', 'rare')).toBeUndefined();
  });

  it('knows the brightness of a light, which counts in percent here', () => {
    const level = (unit?: string) => ({
      arguments: [{ key: 'value', name: 'Brightness', type: 'number', min: 1, max: 100, ...(unit ? { unit } : {}) }],
    });
    const payload = '{"state": "ON", "brightness": {{args.value}}}';
    const light = moved(EXPOSES.colorLight, {
      actions: [send('dim', payload, level()), send('percent', payload, level('%'))],
    });
    expect(light.suggest('actions', 'dim')).toMatchObject({ key: 'brightness', arguments: { value: 'brightness' } });
    // The MQTT device sends 80 of 254, whatever unit it shows; here it would be 80 percent.
    for (const key of ['dim', 'percent'])
      expect(light.action(key, { arg_value: 80 })).toMatchObject(refused('argument_differs'));
  });

  it('reads the brightness only on the same scale', () => {
    const light = (more: object) =>
      moved(EXPOSES.colorLight, {
        states: [read('brightness', { type: 'number', unit: '%', ...more })],
      }).state('brightness', { startWhen: 'above', limit: 90 });
    expect(light({})).toMatchObject(refused('state_differs'));
    expect(light({ factor: 0.39 })).toMatchObject({ data: { state: 'brightness' } });
  });
});

describe('a match by hand', () => {
  const plug = moved(EXPOSES.plug, {
    states: [
      read('power', { type: 'number', unit: 'W' }),
      read('energy', { type: 'number', unit: 'kWh', cumulative: true, factor: 0.001 }),
      read('voltage', { type: 'number', unit: 'V', source: { topic: 'zigbee2mqtt/Other' } }),
    ],
    actions: [
      send('on', '{"state": "OFF"}'),
      send('start', 'ON'),
      send('other', 'ON', { request: { topic: 'zigbee2mqtt/Other/set', payload: 'ON' } }),
      send('odd', '{"state": {{args.x}}0}'),
    ],
  });

  it('never makes an action do something else', () => {
    expect(plug.action('on', {}, { key: 'on' })).toMatchObject(refused('message_differs'));
    expect(plug.action('start', {}, { key: 'off' })).toMatchObject(refused('message_differs'));
    expect(plug.action('start', {}, { key: 'on' })).toMatchObject({ data: { action: 'on' } });
    // Nobody can say what these do to this device.
    for (const key of ['other', 'odd'])
      expect(plug.action(key, {}, { key: 'on' })).toMatchObject(refused('message_unclear'));
    expect(plug.action('start', {}, { key: 'power' })).toHaveProperty('conflict');
    const double = moved(EXPOSES.doubleSwitch, { actions: [send('right', '{"state_l2": "ON"}')] });
    expect(double.action('right', {}, { part: 'l1', key: 'on' })).toMatchObject(refused('message_differs'));
  });

  it('never reads another value or on another scale', () => {
    expect(plug.state('power', {}, { key: 'power' })).toMatchObject({ data: { state: 'power' } });
    expect(plug.state('energy', {}, { key: 'energy' })).toMatchObject(refused('state_differs'));
    expect(plug.state('voltage', {}, { key: 'voltage' })).toMatchObject(refused('state_differs'));
  });

  it('never makes one gesture another one or any message', () => {
    const at2 = { name: 'x', topic: at };
    const button = moved(EXPOSES.button, {
      events: [
        { key: 'twice', ...at2, match: { path: 'action', value: 'double' } },
        { key: 'low', ...at2, match: { path: 'battery', value: '5' } },
        { key: 'action', ...at2 },
        { key: 'any', name: 'x', topic: `${at}/action` },
      ],
    });
    const chosen = (value: string) => ({ key: 'action', filters: { action: value } });
    expect(button.event('twice', chosen('double'))).toHaveProperty('data');
    expect(button.event('twice', chosen('single'))).toMatchObject(refused('event_differs'));
    expect(button.event('low', chosen('single'))).toMatchObject(refused('event_differs'));
    // Every report of the device, also one about its battery.
    expect(button.suggest('events', 'action')).toBeUndefined();
    expect(button.event('action', { key: 'action' })).toMatchObject(refused('event_differs'));
    expect(button.event('any')).toMatchObject({ data: { event: 'action' } });
    expect(button.event('any', chosen('single'))).toMatchObject(refused('event_differs'));
  });
});

describe('what is suggested', () => {
  it('names the action that takes a fixed value in the step', () => {
    const thermostat = moved(EXPOSES.climate, { actions: [send('warm', '{"occupied_heating_setpoint": 21}')] });
    expect(thermostat.suggest('actions', 'warm')).toMatchObject({ key: 'occupied_heating_setpoint' });
    expect(thermostat.action('warm')).toMatchObject(refused('argument_differs'));
  });

  it('sets both channels or stays', () => {
    const double = moved(EXPOSES.doubleSwitch, { actions: [send('both', '{"state_l1": "ON", "state_l2": "ON"}')] });
    expect(double.action('both')).toMatchObject(refused('message_more'));
  });

  it('takes a plain word for what it does', () => {
    const cover = moved(EXPOSES.cover, { actions: [send('open', 'CLOSE'), send('up', 'OPEN')] });
    expect(cover.action('open')).toMatchObject({ data: { action: 'close' } });
    expect(cover.action('up')).toMatchObject({ data: { action: 'open' } });
    const lock = moved(EXPOSES.lock, { actions: [send('lock', 'UNLOCK')] });
    expect(lock.action('lock')).toMatchObject({ data: { action: 'unlock' } });
  });

  it('keeps on with a color only when both say so', () => {
    const light = moved(EXPOSES.colorLight, {
      actions: [
        send('white', '{"color": {"hex": "#ffffff"}}'),
        send('more', '{"state": "ON", "color_temp": 200}'),
        send('on', '{"state": "ON"}'),
      ],
    });
    // The suggestion only leads to the reason: a fixed color stays with a person.
    expect(light.suggest('actions', 'white')).toMatchObject({ key: 'color' });
    expect(light.action('white')).toMatchObject({
      conflict: { code: 'argument_differs', text: { en: expect.stringContaining('to "#ffffff"') } },
    });
    expect(light.action('more')).toMatchObject(refused('message_more'));
    expect(light.action('on')).toMatchObject({ data: { action: 'on' } });
  });

  it('knows a cover that is mounted the other way round', () => {
    const options = (open: string, close: string) => [
      { value: 'OPEN', name: 'Open', match: open },
      { value: 'CLOSE', name: 'Closed', match: close },
    ];
    const cover = (open: string, close: string) =>
      moved(EXPOSES.cover, { states: [read('state', { type: 'enum', options: options(open, close) })] }).state('state');
    expect(cover('CLOSE', 'OPEN')).toMatchObject(refused('state_differs'));
    expect(cover('OPEN', 'CLOSE')).toMatchObject({ data: { state: 'state' } });
  });

  it('reads the last value where the MQTT device did, also of a counter it does not call one', () => {
    const plug = moved(EXPOSES.plug, { states: [read('energy', { type: 'number', unit: 'kWh' })] });
    expect(plug.read('energy')).toMatchObject({ data: { state: 'energy', readFrom: 'last' } });
    expect(plug.state('energy')).toMatchObject(refused('state_differs'));
  });
});
