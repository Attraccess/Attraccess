// The retained messages of Zigbee2MQTT 2.x under `<base>/bridge/`, reduced to what this plugin uses.
import { array, integer, record, text, type Json } from './json';

export interface BridgeInfo {
  version: string | null;
  coordinatorIeee: string | null;
  coordinatorType: string | null;
  /** Milliseconds since 1970 until which new devices may join; null while the network is closed. */
  permitJoinEnd: number | null;
  /** `advanced.output` is `attribute`: no JSON is published, so nothing can be read. */
  jsonDisabled: boolean;
}

export type InterviewState = 'pending' | 'in_progress' | 'successful' | 'failed';

export interface Definition {
  model: string;
  vendor: string;
  description: string;
  exposes: Json[];
  supportsOta: boolean;
}

export interface Z2mDevice {
  ieee: string;
  name: string;
  supported: boolean;
  disabled: boolean;
  interview: InterviewState;
  powerSource: string | null;
  manufacturer: string | null;
  modelId: string | null;
  networkAddress: number | null;
  definition: Definition | null;
  /** The channel names of the endpoints that have one, by endpoint number. */
  endpointNames: Record<number, string>;
}

export interface Z2mGroup {
  id: number;
  name: string;
  members: { ieee: string; endpoint: number }[];
}

const IEEE = /^0x[0-9a-f]{16}$/;

export function readBridgeInfo(payload: unknown): BridgeInfo | null {
  const info = record(payload);
  if (!info || typeof info['version'] !== 'string') return null;
  const coordinator = record(info['coordinator']);
  const advanced = record(record(info['config'])?.['advanced']);
  const ieee = text(coordinator?.['ieee_address'], 18)?.toLowerCase() ?? null;
  return {
    version: text(info['version'], 40),
    coordinatorIeee: ieee && IEEE.test(ieee) ? ieee : null,
    coordinatorType: text(coordinator?.['type'], 80),
    permitJoinEnd: info['permit_join'] === true ? integer(info['permit_join_end']) : null,
    jsonDisabled: advanced?.['output'] === 'attribute',
  };
}

function readDefinition(value: unknown): Definition | null {
  const definition = record(value);
  const model = text(definition?.['model'], 100);
  if (!definition || !model) return null;
  return {
    model,
    vendor: text(definition['vendor'], 100) ?? '',
    description: text(definition['description']) ?? '',
    exposes: array(definition['exposes']).flatMap((entry) => record(entry) ?? []),
    supportsOta: definition['supports_ota'] === true,
  };
}

function readInterview(entry: Json): InterviewState {
  const state = text(entry['interview_state'], 20)?.toLowerCase();
  if (state === 'pending' || state === 'in_progress' || state === 'successful' || state === 'failed') return state;
  if (entry['interviewing'] === true) return 'in_progress';
  return entry['interview_completed'] === false ? 'failed' : 'successful';
}

function readEndpointNames(value: unknown): Record<number, string> {
  const named = Object.entries(record(value) ?? {}).flatMap(([id, endpoint]) => {
    const name = text(record(endpoint)?.['name'], 40);
    return name ? [[Number(id), name] as const] : [];
  });
  return Object.fromEntries(named);
}

/** `bridge/devices` without the coordinator; null when the payload is no list. */
export function readDevices(payload: unknown): Z2mDevice[] | null {
  if (!Array.isArray(payload)) return null;
  return payload.flatMap((value) => {
    const entry = record(value);
    const ieee = text(entry?.['ieee_address'], 18)?.toLowerCase();
    if (!entry || !ieee || !IEEE.test(ieee) || entry['type'] === 'Coordinator') return [];
    return [
      {
        ieee,
        name: text(entry['friendly_name']) ?? ieee,
        supported: entry['supported'] !== false,
        disabled: entry['disabled'] === true,
        interview: readInterview(entry),
        powerSource: text(entry['power_source'], 40),
        manufacturer: text(entry['manufacturer'], 100),
        modelId: text(entry['model_id'], 100),
        networkAddress: integer(entry['network_address']),
        definition: readDefinition(entry['definition']),
        endpointNames: readEndpointNames(entry['endpoints']),
      },
    ];
  });
}

export function readGroups(payload: unknown): Z2mGroup[] | null {
  if (!Array.isArray(payload)) return null;
  return payload.flatMap((value) => {
    const entry = record(value);
    const id = integer(entry?.['id']);
    const name = text(entry?.['friendly_name']);
    if (!entry || id === null || !name || name === 'default_bind_group') return [];
    const members = array(entry['members']).flatMap((member) => {
      const ieee = text(record(member)?.['ieee_address'], 18)?.toLowerCase();
      const endpoint = integer(record(member)?.['endpoint']);
      return ieee && endpoint !== null ? [{ ieee, endpoint }] : [];
    });
    return [{ id, name, members }];
  });
}
