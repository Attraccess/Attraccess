import { FlowScope, ResourceFlowNodeType, ResourceType, getNodeDataSchema } from '@attraccess/application-models';
import { z } from 'zod';
import { ResourceFlowNodeSchemaDto } from '../dto/resource-flow-node-schemas-response.dto';

interface NodePresentation {
  inputs?: string[];
  outputs?: string[];
  isOutput?: boolean;
  isInput?: boolean;
  resourceType?: ResourceType;
  /** A door trigger an access-only door never fires: it only opens (door unlocked). */
  notAccessOnly?: boolean;
  /** Acts on the world outside Attraccess (power, PCs, other systems); see the shared-machine flow warning. */
  hasExternalEffect?: boolean;
  /** The flow scopes the node can be used in; both when omitted. */
  flowScopes?: readonly FlowScope[];
  /** Its settings depend on what is chosen so far: the editor asks for them with every choice, the canvas for a summary. */
  dynamic?: boolean;
}

const DYNAMIC_SCHEMA = { dynamic: true, type: 'object', properties: {}, preview: [] };

const ALL_FLOW_SCOPES: readonly FlowScope[] = ['resource', 'global'];
const RESOURCE_ONLY: readonly FlowScope[] = ['resource'];

const presentations: Record<ResourceFlowNodeType, NodePresentation> = {
  [ResourceFlowNodeType.INPUT_BUTTON]: {
    outputs: ['output'],
    resourceType: ResourceType.Machine,
    flowScopes: RESOURCE_ONLY,
  },
  [ResourceFlowNodeType.INPUT_RESOURCE_USAGE_STARTED]: { outputs: ['output'], resourceType: ResourceType.Machine },
  [ResourceFlowNodeType.INPUT_RESOURCE_USAGE_STOPPED]: { outputs: ['output'], resourceType: ResourceType.Machine },
  [ResourceFlowNodeType.INPUT_RESOURCE_USAGE_TAKEOVER]: { outputs: ['output'], resourceType: ResourceType.Machine },
  [ResourceFlowNodeType.INPUT_RESOURCE_USAGE_PROJECT_SWITCHED]: {
    outputs: ['output'],
    resourceType: ResourceType.Machine,
  },
  [ResourceFlowNodeType.INPUT_RESOURCE_USAGE_PROJECT_REASSIGNED]: {
    outputs: ['output'],
    resourceType: ResourceType.Machine,
  },
  [ResourceFlowNodeType.INPUT_RESOURCE_DOOR_UNLOCKED]: { outputs: ['output'], resourceType: ResourceType.Door },
  [ResourceFlowNodeType.INPUT_RESOURCE_DOOR_LOCKED]: {
    outputs: ['output'],
    resourceType: ResourceType.Door,
    notAccessOnly: true,
  },
  [ResourceFlowNodeType.INPUT_RESOURCE_DOOR_UNLATCHED]: {
    outputs: ['output'],
    resourceType: ResourceType.Door,
    notAccessOnly: true,
  },
  [ResourceFlowNodeType.INPUT_MQTT_MESSAGE_RECEIVED]: { outputs: ['output'] },
  [ResourceFlowNodeType.INPUT_RESOURCE_ACTIVITY_NO_ACTIVITY]: {
    outputs: ['output'],
    resourceType: ResourceType.Machine,
  },
  [ResourceFlowNodeType.OUTPUT_RESOURCE_BILLING_SET_ADDITIONAL_ITEMS]: {
    inputs: ['input'],
    resourceType: ResourceType.Machine,
  },
  [ResourceFlowNodeType.INPUT_DEVICE_STATE_CHANGED]: { outputs: ['output'], dynamic: true },
  [ResourceFlowNodeType.INPUT_DEVICE_EVENT]: { outputs: ['output'], dynamic: true },
  [ResourceFlowNodeType.INPUT_DEVICE_HEALTH_CHANGED]: { outputs: ['output'], dynamic: true },
  [ResourceFlowNodeType.PROCESSING_DEVICE_READ_STATE]: {
    inputs: ['input'],
    outputs: ['output', 'unavailable', 'failure'],
    dynamic: true,
  },
  [ResourceFlowNodeType.PROCESSING_DEVICE_WAIT]: {
    inputs: ['input'],
    outputs: ['output', 'timeout', 'failure'],
    dynamic: true,
  },
  [ResourceFlowNodeType.OUTPUT_DEVICE_CONTROL]: {
    inputs: ['input'],
    outputs: ['output', 'failure'],
    isOutput: true,
    hasExternalEffect: true,
    dynamic: true,
  },
  [ResourceFlowNodeType.OUTPUT_HTTP_SEND_REQUEST]: {
    inputs: ['input'],
    outputs: ['output', 'failure'],
    isOutput: true,
    hasExternalEffect: true,
  },
  [ResourceFlowNodeType.OUTPUT_MQTT_SEND_MESSAGE]: {
    inputs: ['input'],
    outputs: ['output', 'failure'],
    isOutput: true,
    hasExternalEffect: true,
  },
  [ResourceFlowNodeType.OUTPUT_RESOURCE_USAGE_END_SESSION]: {
    inputs: ['input'],
    outputs: ['output', 'failure'],
    isOutput: true,
    resourceType: ResourceType.Machine,
  },
  [ResourceFlowNodeType.OUTPUT_RESOURCE_ACTIVITY_TRACK_ACTIVITY]: {
    inputs: ['input'],
    isOutput: true,
    resourceType: ResourceType.Machine,
  },
  [ResourceFlowNodeType.OUTPUT_RESOURCE_ACTIVITY_OPERATING]: {
    inputs: ['input'],
    outputs: ['output'],
    isOutput: true,
    resourceType: ResourceType.Machine,
  },
  [ResourceFlowNodeType.OUTPUT_RESOURCE_ACTIVITY_IDLE]: {
    inputs: ['input'],
    outputs: ['output'],
    isOutput: true,
    resourceType: ResourceType.Machine,
  },
  [ResourceFlowNodeType.PROCESSING_WAIT]: { inputs: ['input'], outputs: ['output'] },
  [ResourceFlowNodeType.PROCESSING_IF]: { inputs: ['input'], outputs: ['output-true', 'output-false'] },
  [ResourceFlowNodeType.PROCESSING_SET_PAYLOAD]: { inputs: ['input'], outputs: ['output'] },
  [ResourceFlowNodeType.PROCESSING_MQTT_WAIT_FOR_MESSAGE]: { inputs: ['input'], outputs: ['output', 'failure'] },
  [ResourceFlowNodeType.PROCESSING_ERROR]: { inputs: ['input'] },
  [ResourceFlowNodeType.OUTPUT_RESOURCE_HEALTH_HEARTBEAT]: { inputs: ['input'], outputs: ['output'], isOutput: true },
  [ResourceFlowNodeType.OUTPUT_RESOURCE_HEALTH_SET]: { inputs: ['input'], outputs: ['output'], isOutput: true },
  [ResourceFlowNodeType.INPUT_VARIABLE_CHANGED]: { outputs: ['output'] },
  [ResourceFlowNodeType.INPUT_RESOURCE_HEALTH_CHANGED]: { outputs: ['output'] },
  [ResourceFlowNodeType.INPUT_RESOURCE_MAINTENANCE_CREATED]: { outputs: ['output'] },
  [ResourceFlowNodeType.INPUT_RESOURCE_MAINTENANCE_FINISHED]: { outputs: ['output'] },
  [ResourceFlowNodeType.INPUT_RESOURCE_MAINTENANCE_REQUEST_CREATED]: { outputs: ['output'] },
  [ResourceFlowNodeType.PROCESSING_SET_VARIABLES]: { inputs: ['input'], outputs: ['output'] },
  [ResourceFlowNodeType.PROCESSING_GET_VARIABLES]: { inputs: ['input'], outputs: ['output'] },
  [ResourceFlowNodeType.LINK_IN]: { outputs: ['output'] },
  [ResourceFlowNodeType.LINK_OUT]: { inputs: ['input'] },
  [ResourceFlowNodeType.OUTPUT_COMPANION_LOCK_PC]: {
    inputs: ['input'],
    outputs: ['output'],
    isOutput: true,
    hasExternalEffect: true,
  },
  [ResourceFlowNodeType.OUTPUT_COMPANION_UNLOCK_PC]: {
    inputs: ['input'],
    outputs: ['output'],
    isOutput: true,
    hasExternalEffect: true,
  },
  [ResourceFlowNodeType.INPUT_COMPANION_IDLE]: { inputs: [], outputs: ['output'] },
  [ResourceFlowNodeType.INPUT_COMPANION_ACTIVE]: { inputs: [], outputs: ['output'] },
  [ResourceFlowNodeType.INPUT_COMPANION_FOREGROUND_APP_CHANGED]: { inputs: [], outputs: ['output'] },
  [ResourceFlowNodeType.INPUT_COMPANION_USB_DEVICE_CONNECTED]: { inputs: [], outputs: ['output'] },
  [ResourceFlowNodeType.INPUT_COMPANION_USB_DEVICE_DISCONNECTED]: { inputs: [], outputs: ['output'] },
  [ResourceFlowNodeType.INPUT_METERING_START]: {
    outputs: ['output'],
    resourceType: ResourceType.Machine,
    flowScopes: RESOURCE_ONLY,
  },
  [ResourceFlowNodeType.INPUT_METERING_COLLECT]: {
    outputs: ['output'],
    resourceType: ResourceType.Machine,
    flowScopes: RESOURCE_ONLY,
  },
  [ResourceFlowNodeType.OUTPUT_METERING_READY]: {
    inputs: ['input'],
    resourceType: ResourceType.Machine,
    flowScopes: RESOURCE_ONLY,
  },
  [ResourceFlowNodeType.OUTPUT_METERING_REPORT]: { inputs: ['input'], flowScopes: RESOURCE_ONLY },
};

export function coreNodeHasExternalEffect(type: string): boolean {
  return presentations[type as ResourceFlowNodeType]?.hasExternalEffect === true;
}

/** The resource type a core node is restricted to; undefined when it works for every type. */
export function getCoreNodeResourceType(type: string): ResourceType | undefined {
  return presentations[type as ResourceFlowNodeType]?.resourceType;
}

/** The flow scopes of a core node type; undefined for types that are not core node types. */
export function getCoreNodeFlowScopes(type: string): FlowScope[] | undefined {
  const presentation = presentations[type as ResourceFlowNodeType];
  return presentation ? [...(presentation.flowScopes ?? ALL_FLOW_SCOPES)] : undefined;
}

/** Whether a node works on a resource of this type; an access-only door only fires the door unlocked trigger. */
function nodeSupportedByResource(type: ResourceFlowNodeType, resourceType: ResourceType, accessOnly: boolean): boolean {
  const presentation = presentations[type];
  if (presentation.resourceType !== undefined && presentation.resourceType !== resourceType) return false;
  return !(accessOnly && presentation.notAccessOnly);
}

/**
 * The resource type (and whether the door is access only) only filters nodes for resource flows; pass it for
 * those. Global flows have no resource, so every node counts as supported by it (scope support is reported through
 * `supportedFlowScopes`).
 */
export function getCoreNodeSchemas(resourceType?: ResourceType, accessOnly = false): ResourceFlowNodeSchemaDto[] {
  return Object.values(ResourceFlowNodeType).map((type) => coreNodeSchema(type, resourceType, accessOnly));
}

export function coreNodeSchema(
  type: ResourceFlowNodeType,
  resourceType?: ResourceType,
  accessOnly = false,
): ResourceFlowNodeSchemaDto {
  const presentation = presentations[type];
  return {
    type,
    configSchema: presentation.dynamic
      ? { ...DYNAMIC_SCHEMA }
      : z.toJSONSchema(getNodeDataSchema(type), { io: 'input' }),
    inputs: [...(presentation.inputs ?? [])],
    outputs: [...(presentation.outputs ?? [])],
    supportedByResource: resourceType === undefined || nodeSupportedByResource(type, resourceType, accessOnly),
    supportedFlowScopes: [...(presentation.flowScopes ?? ALL_FLOW_SCOPES)],
    isOutput: presentation.isOutput ?? false,
    isInput: presentation.isInput ?? false,
  };
}
