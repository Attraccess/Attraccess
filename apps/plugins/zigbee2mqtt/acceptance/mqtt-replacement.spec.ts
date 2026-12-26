// An MQTT device somebody defined over the topics of a Zigbee device, moved to what this plugin really describes: what
// core suggests has to fit the keys of the mapping, and must never turn a flow into its opposite.
import { MqttDeviceDefinitionSchema } from '../../../../libs/application-models/src';
import { mqttDescriptionOf } from '../../../api/src/devices/custom/model/mqtt-description';
import { convertNode, type Replacement } from '../../../api/src/resources/flows/device-replacement/convert-node';
import type { Matches } from '../../../api/src/resources/flows/device-replacement/matches';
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
  const from = { description: mqttDescriptionOf({ id: 'm1', name: 'Saw', definition }), definition, topic: at };
  const suggest = (kind: keyof Matches, key: string) => suggestion(kind, key, from, { description: to }).match;
  const device = { provider: 'mqtt', deviceId: 'm1' };
  const convert = (type: string, kind: keyof Matches, key: string, data: object) => {
    const match = suggest(kind, key);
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
    state: (key: string, more: object = {}) =>
      convert('input.device.state-changed', 'states', key, { part: 'main', state: key, ...more }),
    event: (key: string) => convert('input.device.event', 'events', key, { part: 'main', event: key }),
    action: (key: string, more: object = {}) =>
      convert('output.device.control', 'actions', key, { parts: ['main'], action: key, ...more }),
  };
}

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

  it('finds the brightness of a light, which counts in percent here', () => {
    const level = (unit?: string) => ({
      arguments: [{ key: 'value', name: 'Brightness', type: 'number', min: 1, max: 100, ...(unit ? { unit } : {}) }],
    });
    const payload = '{"state": "ON", "brightness": {{args.value}}}';
    const light = moved(EXPOSES.colorLight, {
      actions: [send('dim', payload, level()), send('percent', payload, level('%'))],
    });
    expect(light.suggest('actions', 'dim')).toMatchObject({ key: 'brightness', arguments: { value: 'brightness' } });
    expect(light.action('dim', { arg_value: 80 })).toMatchObject({ conflict: { code: 'argument_differs' } });
    expect(light.action('percent', { arg_value: 80 })).toMatchObject({ data: { arg_brightness: 80 } });
  });
});
