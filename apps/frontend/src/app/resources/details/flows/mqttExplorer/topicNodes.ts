import { CUSTOM_DEVICE_PROVIDER } from '@attraccess/application-models';
import { ResourceFlowNodeType } from '@attraccess/react-query-client';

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

/** The settings of a node that uses the event or state; only the name of its result is kept. */
export function topicNodeData({ as, deviceId, key }: TopicTarget, current: Record<string, unknown> = {}) {
  return {
    provider: CUSTOM_DEVICE_PROVIDER,
    deviceId,
    part: 'main',
    [as]: key,
    label: typeof current.label === 'string' && current.label !== '' ? current.label : 'device',
  };
}
