// What the `plugin.shelly.control` node can drive, one entry per component kind (ATT-1556). A kind names the
// components a device has (from its status read), the actions it offers and how one is sent. The node stores
// `component: { kind, id }`, so a new kind (light, cover, …) is a new entry here, never a change to stored node data.
import type { DeviceCredentials, ShellyHttpClient } from '../communication/http-client';

export interface Localized {
  en: string;
  de: string;
}

/** The device a call goes to, with the stored credentials. */
export interface ControlTarget extends DeviceCredentials {
  ipAddress: string;
  generation: number;
}

/**
 * What the device reported after the action, in the kind's own terms; the node spreads it into `payload.shelly` next to
 * the device, component and action (a switch reports `{ on }`).
 */
export type ControlState = Record<string, unknown>;

export interface ShellyControlKind {
  kind: string;
  label: Localized;
  /** The name of one component, e.g. "Switch 0". */
  componentLabel(id: number): Localized;
  actions: readonly { id: string; label: Localized }[];
  /** The ids of this kind's components in a status read (Gen1 `/status`, Gen2+ `Shelly.GetStatus`). */
  componentIds(generation: number, status: unknown): number[];
  /** Sends one action. Never retried: a toggle is not idempotent. */
  run(http: ShellyHttpClient, target: ControlTarget, id: number, action: string): Promise<ControlState>;
}

const record = (value: unknown): Record<string, unknown> =>
  value !== null && typeof value === 'object' ? (value as Record<string, unknown>) : {};

const bool = (value: unknown): boolean | null => (typeof value === 'boolean' ? value : null);

/** Gen2+ components are status keys `<kind>:<id>`, e.g. `switch:0`. */
export function gen2ComponentIds(status: unknown, prefix: string): number[] {
  return Object.keys(record(status))
    .map((key) => /^([a-z]+):(\d+)$/.exec(key))
    .filter((match): match is RegExpExecArray => match !== null && match[1] === prefix)
    .map((match) => Number(match[2]))
    .sort((a, b) => a - b);
}

/** Gen1 relays are the entries of `relays` in `/status`; their index is the id. */
function gen1RelayIds(status: unknown): number[] {
  const relays = record(status).relays;
  return Array.isArray(relays) ? relays.map((_, index) => index) : [];
}

type SwitchAction = 'on' | 'off' | 'toggle';

/** A switch's state after the action: whether the output is on, null when the device does not say. */
interface SwitchState extends ControlState {
  on: boolean | null;
}

async function runSwitch(
  http: ShellyHttpClient,
  target: ControlTarget,
  id: number,
  action: SwitchAction,
): Promise<SwitchState> {
  const base = `http://${target.ipAddress}`;
  if (target.generation === 1) {
    // Gen1 answers with the relay's state after the change.
    const reply = await http.getJson(`${base}/relay/${id}?turn=${action}`, target);
    return { on: bool(record(reply).ison) };
  }
  // Gen2+ answers with the state before the change (`was_on`).
  if (action === 'toggle') {
    const wasOn = bool(record(await http.postJson(`${base}/rpc/Switch.Toggle`, { id }, target)).was_on);
    return { on: wasOn === null ? null : !wasOn };
  }
  await http.postJson(`${base}/rpc/Switch.Set`, { id, on: action === 'on' }, target);
  return { on: action === 'on' };
}

const switchKind: ShellyControlKind = {
  kind: 'switch',
  label: { en: 'Switch output', de: 'Schaltausgang' },
  componentLabel: (id) => ({ en: `Switch ${id}`, de: `Schalter ${id}` }),
  actions: [
    { id: 'on', label: { en: 'On', de: 'Ein' } },
    { id: 'off', label: { en: 'Off', de: 'Aus' } },
    { id: 'toggle', label: { en: 'Toggle', de: 'Umschalten' } },
  ],
  componentIds: (generation, status) => (generation === 1 ? gen1RelayIds(status) : gen2ComponentIds(status, 'switch')),
  run: (http, target, id, action) => runSwitch(http, target, id, action as SwitchAction),
};

export const CONTROL_KINDS: readonly ShellyControlKind[] = [switchKind];

export function controlKind(kind: unknown): ShellyControlKind | null {
  return CONTROL_KINDS.find((candidate) => candidate.kind === kind) ?? null;
}
