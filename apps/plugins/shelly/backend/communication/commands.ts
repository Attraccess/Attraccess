// How an action is said to a device: an RPC method (Gen2 and later) or an HTTP path (Gen1).
import type { ActionKey, ShellyComponent } from '../state/component';

const NAMESPACES: Record<string, string> = {
  switch: 'Switch',
  light: 'Light',
  rgb: 'RGB',
  rgbw: 'RGBW',
  cct: 'CCT',
  rgbcct: 'RGBCCT',
  cover: 'Cover',
};

export interface RpcCommand {
  method: string;
  params: Record<string, unknown>;
}

export function rpcCommand({ kind, id }: ShellyComponent, action: ActionKey, value: unknown): RpcCommand {
  const commands: Record<ActionKey, [method: string, params?: Record<string, unknown>]> = {
    on: ['Set', { on: true }],
    off: ['Set', { on: false }],
    toggle: ['Toggle'],
    brightness: ['Set', { brightness: value }],
    open: ['Open'],
    close: ['Close'],
    stop: ['Stop'],
    position: ['GoToPosition', { pos: value }],
  };
  const [method, params] = commands[action];
  return { method: `${NAMESPACES[kind]}.${method}`, params: { id, ...params } };
}

/** RGBW2 has an endpoint per mode; only its white channels have a brightness. Every other light answers at `/light`. */
function lightPath(model: string | null, component: ShellyComponent): string {
  if (model !== 'SHRGBW2') return 'light';
  return component.actions.includes('brightness') ? 'white' : 'color';
}

export function httpCommand(
  model: string | null,
  component: ShellyComponent,
  action: ActionKey,
  value: unknown,
): string {
  const { kind, id } = component;
  if (kind === 'cover') {
    const go = action === 'position' ? `to_pos&roller_pos=${Number(value)}` : action;
    return `/roller/${id}?go=${go}`;
  }
  const path = kind === 'switch' ? 'relay' : lightPath(model, component);
  return `/${path}/${id}?${action === 'brightness' ? `brightness=${Number(value)}` : `turn=${action}`}`;
}
