import { CUSTOM_DEVICE_PROVIDER } from '@attraccess/application-models';
import { ResourceFlowNodeType } from '@attraccess/react-query-client';
import type { ValueType } from '../../../../mqtt/explorer/payloadValues';

export interface TopicTarget {
  as: 'event' | 'state';
  deviceId: string;
  /** Key of the event or state. */
  key: string;
}

/** The nodes that can take an event or a state without further settings. */
const TYPES: Record<TopicTarget['as'], readonly string[]> = {
  event: [ResourceFlowNodeType.INPUT_DEVICE_EVENT],
  state: [ResourceFlowNodeType.INPUT_DEVICE_STATE_CHANGED, ResourceFlowNodeType.PROCESSING_DEVICE_READ_STATE],
};

export const newNodeTypeFor = (as: TopicTarget['as']): string => TYPES[as][0];

export const fitsTopic = (as: TopicTarget['as'], node: { type?: string }): boolean =>
  node.type !== undefined && TYPES[as].includes(node.type);

type NodeData = Record<string, unknown>;
/** What the topic becomes; the settings of a node depend on the type of its state. */
export type TopicKind = { as: 'event' } | { as: 'state'; type: ValueType };
export type ResetSetting = 'startWhen' | 'minimumChange' | 'filters' | 'readFrom';

const START_KEYS = ['startWhen', 'equals', 'limit', 'hysteresis', 'minimumChange'];
const filterKeysOf = (data: NodeData) => Object.keys(data).filter((key) => key.startsWith('filter_'));
const isSet = (value: unknown) => value !== undefined && value !== null && value !== '';

/** The type of state a start condition was made for; null for any change. */
function conditionType({ startWhen, equals }: NodeData): ValueType | null {
  if (startWhen === 'above' || startWhen === 'below') return 'number';
  if (startWhen !== 'becomes') return null;
  return equals === 'true' || equals === 'false' ? 'boolean' : 'text';
}

function resetKeys(data: NodeData, kind: TopicKind): Partial<Record<ResetSetting, string[]>> {
  // An event of a self-defined device has no filters, and a topic cannot be asked for its value.
  if (kind.as === 'event') return { filters: filterKeysOf(data).filter((key) => isSet(data[key])) };
  const condition = conditionType(data);
  const isOtherType = condition !== null && condition !== kind.type;
  return {
    startWhen: isOtherType ? START_KEYS : [],
    minimumChange:
      condition === null && Number(data.minimumChange) > 0 && kind.type !== 'number' ? ['minimumChange'] : [],
    readFrom: data.readFrom === 'device' ? ['readFrom'] : [],
  };
}

/** The settings of a node that do not fit the event or state it is to use. */
export const settingsToReset = (data: NodeData, kind: TopicKind): ResetSetting[] =>
  Object.entries(resetKeys(data, kind)).flatMap(([setting, keys]) =>
    keys.length > 0 ? [setting as ResetSetting] : [],
  );

/** The settings of a node that uses the event or state. What still fits stays as it was. */
export function topicNodeData({ deviceId, key }: Omit<TopicTarget, 'as'>, kind: TopicKind, current: NodeData = {}) {
  const dropped = new Set(Object.values(resetKeys(current, kind)).flat());
  return {
    ...Object.fromEntries(Object.entries(current).filter(([name]) => !dropped.has(name))),
    provider: CUSTOM_DEVICE_PROVIDER,
    deviceId,
    part: 'main',
    [kind.as]: key,
    label: typeof current.label === 'string' && current.label !== '' ? current.label : 'device',
  };
}
