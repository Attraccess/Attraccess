// A Shelly that moved to Zigbee, as both providers describe it.
import type { DeviceDescription } from '@attraccess/plugins-backend-sdk';

export const name = (en: string) => ({ en, de: en });
export const onState = { key: 'on', name: name('State'), type: 'boolean' as const, readable: true };
export const energy = { key: 'energy', name: name('Energy'), type: 'number' as const, unit: 'kWh', cumulative: true };
export const setOn = { key: 'on', name: name('Turn on'), timeoutSeconds: 10, confirms: true };
export const press = { key: 'short', name: name('Pressed briefly') };

export const device = (id: string, parts: DeviceDescription['parts'], more: Partial<DeviceDescription> = {}) => ({
  id,
  name: id,
  health: { state: 'reachable' as const, reason: null, since: null },
  parts,
  ...more,
});
export const part = (key: string, more: Partial<DeviceDescription['parts'][number]> = {}) => ({
  key,
  name: name(key),
  states: [onState, energy],
  events: [],
  actions: [setOn],
  ...more,
});

export const shelly = device('AABB', [part('switch:0', { events: [press] })], {
  replacedBy: { provider: 'zigbee2mqtt', deviceId: '0x1', parts: { 'switch:0': 'main' } },
});
export const zigbee = device('0x1', [part('main')]);

export const ref = { provider: 'shelly', deviceId: 'AABB' };
export const control = { ...ref, parts: ['switch:0'], action: 'on', label: 'start_1' };
