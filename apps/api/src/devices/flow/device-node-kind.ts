import { ResourceFlowNodeType } from '@attraccess/application-models';

export type DeviceNodeKind = 'changed' | 'event' | 'health' | 'read' | 'wait' | 'control';

const KINDS: Partial<Record<string, DeviceNodeKind>> = {
  [ResourceFlowNodeType.INPUT_DEVICE_STATE_CHANGED]: 'changed',
  [ResourceFlowNodeType.INPUT_DEVICE_EVENT]: 'event',
  [ResourceFlowNodeType.INPUT_DEVICE_HEALTH_CHANGED]: 'health',
  [ResourceFlowNodeType.PROCESSING_DEVICE_READ_STATE]: 'read',
  [ResourceFlowNodeType.PROCESSING_DEVICE_WAIT]: 'wait',
  [ResourceFlowNodeType.OUTPUT_DEVICE_CONTROL]: 'control',
};

/** What a device node does; null for every other node type. */
export const deviceNodeKindOf = (type: string): DeviceNodeKind | null => KINDS[type] ?? null;

export const DEVICE_NODE_TYPES: readonly string[] = Object.keys(KINDS);
