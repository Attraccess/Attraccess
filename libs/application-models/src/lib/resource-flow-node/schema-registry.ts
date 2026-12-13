import { z } from 'zod';
import { ResourceFlowNodeType } from '../node-type';
import { ExternalEffectFailureBehavior, ExternalEffectFailureBehaviorSchema } from './external-effect-policy';
import { DeviceNodeDataSchema } from './device-schemas';
import {
  NodeWithoutDataSchema,
  ButtonNodeDataSchema,
  WaitNodeDataSchema,
  IfNodeDataSchema,
  SetPayloadNodeDataSchema,
  ErrorNodeDataSchema,
} from './processing-schemas';
import {
  BillingTransactionItemCreateSchema,
  ResourceActivityTrackActivityNodeDataSchema,
  ResourceOperatingTransitionNodeDataSchema,
  InputResourceActivityNoActivityNodeDataSchema,
  ResourceUsageEndSessionNodeDataSchema,
} from './resource-schemas';
import {
  SetVariablesNodeDataSchema,
  GetVariablesNodeDataSchema,
  VariableChangedNodeDataSchema,
} from './variable-schemas';
import { LinkInNodeDataSchema, LinkOutNodeDataSchema } from './link-schemas';
import { ResourceHealthHeartbeatNodeDataSchema, ResourceHealthSetNodeDataSchema } from './health-schemas';
import {
  MeteringStartNodeDataSchema,
  MeteringCollectNodeDataSchema,
  MeteringReadyNodeDataSchema,
  MeteringReportNodeDataSchema,
} from './metering-schemas';

const nodeDataSchemas = {
  [ResourceFlowNodeType.INPUT_BUTTON]: ButtonNodeDataSchema,
  [ResourceFlowNodeType.INPUT_RESOURCE_USAGE_STARTED]: NodeWithoutDataSchema,
  [ResourceFlowNodeType.INPUT_RESOURCE_USAGE_STOPPED]: NodeWithoutDataSchema,
  [ResourceFlowNodeType.INPUT_RESOURCE_USAGE_TAKEOVER]: NodeWithoutDataSchema,
  [ResourceFlowNodeType.INPUT_RESOURCE_USAGE_PROJECT_SWITCHED]: NodeWithoutDataSchema,
  [ResourceFlowNodeType.INPUT_RESOURCE_USAGE_PROJECT_REASSIGNED]: NodeWithoutDataSchema,
  [ResourceFlowNodeType.INPUT_RESOURCE_DOOR_UNLOCKED]: NodeWithoutDataSchema,
  [ResourceFlowNodeType.INPUT_RESOURCE_DOOR_LOCKED]: NodeWithoutDataSchema,
  [ResourceFlowNodeType.INPUT_RESOURCE_DOOR_UNLATCHED]: NodeWithoutDataSchema,
  [ResourceFlowNodeType.INPUT_RESOURCE_ACTIVITY_NO_ACTIVITY]: InputResourceActivityNoActivityNodeDataSchema,
  [ResourceFlowNodeType.OUTPUT_RESOURCE_BILLING_SET_ADDITIONAL_ITEMS]: BillingTransactionItemCreateSchema,
  [ResourceFlowNodeType.INPUT_DEVICE_STATE_CHANGED]: DeviceNodeDataSchema,
  [ResourceFlowNodeType.INPUT_DEVICE_EVENT]: DeviceNodeDataSchema,
  [ResourceFlowNodeType.INPUT_DEVICE_HEALTH_CHANGED]: DeviceNodeDataSchema,
  [ResourceFlowNodeType.PROCESSING_DEVICE_READ_STATE]: DeviceNodeDataSchema,
  [ResourceFlowNodeType.PROCESSING_DEVICE_WAIT]: DeviceNodeDataSchema,
  [ResourceFlowNodeType.OUTPUT_DEVICE_CONTROL]: DeviceNodeDataSchema,
  [ResourceFlowNodeType.PROCESSING_WAIT]: WaitNodeDataSchema,
  [ResourceFlowNodeType.PROCESSING_IF]: IfNodeDataSchema,
  [ResourceFlowNodeType.PROCESSING_SET_PAYLOAD]: SetPayloadNodeDataSchema,
  [ResourceFlowNodeType.PROCESSING_ERROR]: ErrorNodeDataSchema,
  [ResourceFlowNodeType.OUTPUT_RESOURCE_USAGE_END_SESSION]: ResourceUsageEndSessionNodeDataSchema,
  [ResourceFlowNodeType.OUTPUT_RESOURCE_ACTIVITY_TRACK_ACTIVITY]: ResourceActivityTrackActivityNodeDataSchema,
  [ResourceFlowNodeType.OUTPUT_RESOURCE_ACTIVITY_OPERATING]: ResourceOperatingTransitionNodeDataSchema,
  [ResourceFlowNodeType.OUTPUT_RESOURCE_ACTIVITY_IDLE]: ResourceOperatingTransitionNodeDataSchema,
  [ResourceFlowNodeType.OUTPUT_RESOURCE_HEALTH_HEARTBEAT]: ResourceHealthHeartbeatNodeDataSchema,
  [ResourceFlowNodeType.OUTPUT_RESOURCE_HEALTH_SET]: ResourceHealthSetNodeDataSchema,
  [ResourceFlowNodeType.PROCESSING_SET_VARIABLES]: SetVariablesNodeDataSchema,
  [ResourceFlowNodeType.PROCESSING_GET_VARIABLES]: GetVariablesNodeDataSchema,
  [ResourceFlowNodeType.INPUT_VARIABLE_CHANGED]: VariableChangedNodeDataSchema,
  [ResourceFlowNodeType.LINK_IN]: LinkInNodeDataSchema,
  [ResourceFlowNodeType.LINK_OUT]: LinkOutNodeDataSchema,
  [ResourceFlowNodeType.INPUT_RESOURCE_HEALTH_CHANGED]: NodeWithoutDataSchema,
  [ResourceFlowNodeType.INPUT_RESOURCE_MAINTENANCE_CREATED]: NodeWithoutDataSchema,
  [ResourceFlowNodeType.INPUT_RESOURCE_MAINTENANCE_FINISHED]: NodeWithoutDataSchema,
  [ResourceFlowNodeType.INPUT_RESOURCE_MAINTENANCE_REQUEST_CREATED]: NodeWithoutDataSchema,
  [ResourceFlowNodeType.INPUT_METERING_START]: MeteringStartNodeDataSchema,
  [ResourceFlowNodeType.INPUT_METERING_COLLECT]: MeteringCollectNodeDataSchema,
  [ResourceFlowNodeType.OUTPUT_METERING_READY]: MeteringReadyNodeDataSchema,
  [ResourceFlowNodeType.OUTPUT_METERING_REPORT]: MeteringReportNodeDataSchema,
} satisfies Record<ResourceFlowNodeType, z.ZodType>;

export function getNodeDataSchema(nodeType: ResourceFlowNodeType) {
  if (!Object.hasOwn(nodeDataSchemas, nodeType)) throw new Error(`Unknown node type: ${nodeType}`);
  return nodeDataSchemas[nodeType];
}

/** Nodes that fail the flow unless they say otherwise: a device that did not act must not pass unnoticed. */
const DEVICE_EXECUTION_NODES: ReadonlySet<string> = new Set([
  ResourceFlowNodeType.PROCESSING_DEVICE_READ_STATE,
  ResourceFlowNodeType.PROCESSING_DEVICE_WAIT,
  ResourceFlowNodeType.OUTPUT_DEVICE_CONTROL,
]);

export function getExternalEffectFailureBehavior(
  nodeType: ResourceFlowNodeType,
  data: unknown,
): ExternalEffectFailureBehavior | undefined {
  if (DEVICE_EXECUTION_NODES.has(nodeType)) {
    const behavior = (data as { failureBehavior?: unknown } | null)?.failureBehavior;
    return ExternalEffectFailureBehaviorSchema.safeParse(behavior ?? 'fail-flow').data ?? 'fail-flow';
  }
  // Unlike a device node, a saved "End session" without the setting has no policy: its error fails the flow unchanged.
  if (nodeType !== ResourceFlowNodeType.OUTPUT_RESOURCE_USAGE_END_SESSION) return undefined;
  if (typeof data !== 'object' || data === null || !('failureBehavior' in data)) return undefined;
  return ResourceUsageEndSessionNodeDataSchema.safeParse(data).data?.failureBehavior;
}
