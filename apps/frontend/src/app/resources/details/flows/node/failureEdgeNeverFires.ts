import type { ExternalEffectFailureBehavior } from '@attraccess/application-models';
import { ResourceFlowNodeType, type ResourceFlowNodeSchemaDto } from '@attraccess/react-query-client';

/** The On failure value that makes the engine follow a node's Failure edge. */
export const FAILURE_OUTPUT: ExternalEffectFailureBehavior = 'failure-output';

const FAILURE_HANDLE = 'failure';
// Same core-vs-plugin test as the engine's resolveNodeFailurePolicy.
const CORE_NODE_TYPES: ReadonlySet<string> = new Set(Object.values(ResourceFlowNodeType));

export interface FailureEdgeNeverFiresInput {
  schema: Pick<ResourceFlowNodeSchemaDto, 'type' | 'outputs' | 'configSchema'>;
  nodeId: string;
  data: Record<string, unknown> | undefined;
  edges: ReadonlyArray<{ source: string; sourceHandle?: string | null }>;
}

/**
 * Whether the node has an edge on its Failure output that can never run: since ATT-1415 the engine follows a Failure
 * edge only when the node fails with On failure (`failureBehavior`) set to `failure-output`. An unset value counts as
 * "not failure-output", as core nodes then fail the flow.
 *
 * Plugin nodes decide their behaviour in `getFailureBehavior(config)`, which the editor cannot run. They follow the
 * core convention only when they declare a `failureBehavior` config property that allows `failure-output` (or carry
 * the key in their data, for dynamic schemas); without it the editor cannot know their behaviour and never warns.
 */
export function failureEdgeNeverFires({ schema, nodeId, data, edges }: FailureEdgeNeverFiresInput): boolean {
  if (!schema.outputs.includes(FAILURE_HANDLE)) return false;
  if (!usesFailureBehaviorSetting(schema, data)) return false;
  if (data?.failureBehavior === FAILURE_OUTPUT) return false;
  return edges.some((edge) => edge.source === nodeId && edge.sourceHandle === FAILURE_HANDLE);
}

function usesFailureBehaviorSetting(
  schema: FailureEdgeNeverFiresInput['schema'],
  data: FailureEdgeNeverFiresInput['data'],
) {
  if (CORE_NODE_TYPES.has(schema.type)) return true;
  const properties = schema.configSchema['properties'] as Record<string, { enum?: unknown[] }> | undefined;
  const property = properties?.['failureBehavior'];
  if (property) return !Array.isArray(property.enum) || property.enum.includes(FAILURE_OUTPUT);
  return Boolean(data && 'failureBehavior' in data);
}
