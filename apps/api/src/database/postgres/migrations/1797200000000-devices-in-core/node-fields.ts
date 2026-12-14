// The settings of each node that read the data of the flow.
import { toPath } from 'lodash-es';
import { HTTP_SEND, MQTT_SEND } from './flows';
import type { Data, FlowNode } from './flows';
import { listOf } from './node-outputs';

export interface Field {
  path: readonly (string | number)[];
  /** `read`: a place in the data; `write`: a place that gets a value. */
  kind: 'template' | 'read' | 'write';
  value: string;
}

type Entry = [path: Field['path'], kind: Field['kind'], value: unknown];

export const IF = 'processing.if';
export const BILLING = 'output.resource.billing.calculation.set-additional-items';
export const HEALTH_SET = 'output.resource.health.set';

const templates = (data: Data, keys: readonly string[]): Entry[] => keys.map((key) => [[key], 'template', data[key]]);
const isRecord = (value: unknown): value is Data => typeof value === 'object' && value !== null;

const list = (data: Data, key: string, kinds: Readonly<Record<string, Field['kind']>>): Entry[] =>
  listOf(data[key]).flatMap((entry, index) =>
    Object.entries(kinds).map(([name, kind]): Entry => [[key, index, name], kind, (entry as Data)[name]]),
  );

const FIELDS: Readonly<Record<string, (data: Data) => Entry[]>> = {
  [IF]: (data) => [
    [['path'], 'read', data.path],
    ...(data.comparisonValueIsPath ? [[['comparisonValue'], 'read', data.comparisonValue] as Entry] : []),
  ],
  'processing.set-payload': (data) => list(data, 'entries', { key: 'write', value: 'template' }),
  'processing.variables.set': (data) => list(data, 'variables', { key: 'template', value: 'template' }),
  'processing.variables.get': (data) => list(data, 'variables', { key: 'template', payloadPath: 'write' }),
  'processing.error': (data) => templates(data, ['message']),
  'output.resource.usage.end-session': (data) => templates(data, ['notes', 'userId']),
  [BILLING]: (data) => templates(data, ['externalReference']),
  [HEALTH_SET]: (data) => templates(data, ['identifier', 'reason']),
  'output.resource.metering.ready': (data) => templates(data, ['baselineValue', 'source']),
  'output.resource.metering.report': (data) => templates(data, ['value', 'observedAt', 'source', 'usageId']),
  [MQTT_SEND]: (data) => templates(data, ['topic', 'payload', 'responseTopic']),
  [HTTP_SEND]: (data) => [
    ...templates(data, ['url', 'method', 'body']),
    ...Object.entries(isRecord(data.headers) ? data.headers : {}).map(([name, value]): Entry => [
      ['headers', name],
      'template',
      value,
    ]),
  ],
};

export const fieldsOf = ({ type, data }: FlowNode): Field[] =>
  (FIELDS[type]?.(data) ?? []).flatMap(([path, kind, value]) =>
    typeof value === 'string' && value !== '' ? [{ path, kind, value }] : [],
  );

/** The name a node reads from the root by itself, without a setting that says so. */
export function impliedNames({ type }: FlowNode): readonly string[] {
  if (type === BILLING) return ['quantity', 'externalReference'];
  return type === HEALTH_SET ? ['health'] : [];
}

export const fieldName = ({ path }: Pick<Field, 'path'>): string =>
  path.reduce<string>((name, key) => {
    if (typeof key === 'number') return `${name}[${key}]`;
    return name === '' ? key : `${name}.${key}`;
  }, '');

/** A copy of the settings with another value at one place. */
export function withField(data: Data, [key, ...rest]: Field['path'], value: unknown): Data {
  if (key === undefined) return data;
  const copy = (Array.isArray(data) ? [...data] : { ...data }) as Data;
  copy[key] = rest.length === 0 ? value : withField(data[key] as Data, rest, value);
  return copy;
}

const ROOT_OF_PATH = /^(\[(?:"[^"]*"|'[^']*'|[^\]]*)\]|[^.[\]]+)/;

/** The first name of a place in the data, as the nodes read it; null for one that cannot be taken apart. */
export function rootOfPath(value: string): { name: string; nested: boolean; written: string } | null {
  const [name, ...rest] = toPath(value);
  const written = ROOT_OF_PATH.exec(value)?.[0];
  return name && written ? { name, nested: rest.length > 0, written } : null;
}
