import type { ActionKey, ShellyComponent } from '../state/component';
import { httpCommand, rpcCommand } from './commands';

const component = (kind: string, id: number, actions: ActionKey[] = []): ShellyComponent => ({
  kind,
  id,
  states: [],
  actions,
  events: [],
});

describe('actions of later devices', () => {
  it.each([
    ['switch', 'on', undefined, 'Switch.Set', { id: 1, on: true }],
    ['switch', 'off', undefined, 'Switch.Set', { id: 1, on: false }],
    ['switch', 'toggle', undefined, 'Switch.Toggle', { id: 1 }],
    ['rgbcct', 'brightness', 30, 'RGBCCT.Set', { id: 1, brightness: 30 }],
    ['cover', 'open', undefined, 'Cover.Open', { id: 1 }],
    ['cover', 'close', undefined, 'Cover.Close', { id: 1 }],
    ['cover', 'stop', undefined, 'Cover.Stop', { id: 1 }],
    ['cover', 'position', 25, 'Cover.GoToPosition', { id: 1, pos: 25 }],
  ] as const)('%s %s', (kind, action, value, method, params) => {
    expect(rpcCommand(component(kind, 1), action, value)).toEqual({ method, params });
  });
});

describe('actions of Gen1 devices', () => {
  it.each([
    ['SHSW-1', 'switch', 'toggle', undefined, '/relay/1?turn=toggle'],
    ['SHSW-25', 'cover', 'open', undefined, '/roller/1?go=open'],
    ['SHSW-25', 'cover', 'position', 25, '/roller/1?go=to_pos&roller_pos=25'],
    ['SHDM-2', 'light', 'on', undefined, '/light/1?turn=on'],
    ['SHDM-2', 'light', 'brightness', 30, '/light/1?brightness=30'],
    ['SHRGBW2', 'light', 'off', undefined, '/color/1?turn=off'],
  ] as const)('%s %s %s', (model, kind, action, value, path) => {
    expect(httpCommand(model, component(kind, 1), action, value)).toBe(path);
  });

  it('uses the white channel of an RGBW2 in white mode', () => {
    expect(httpCommand('SHRGBW2', component('light', 2, ['brightness']), 'brightness', 7)).toBe(
      '/white/2?brightness=7',
    );
  });
});
