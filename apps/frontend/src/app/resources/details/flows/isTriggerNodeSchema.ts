import type { ResourceFlowNodeSchemaDto } from '@attraccess/react-query-client';

type TriggerShape = Partial<Pick<ResourceFlowNodeSchemaDto, 'isInput' | 'inputs' | 'outputs'>>;

/**
 * Whether a node starts a flow run. Core triggers report no `isInput` (only plugin triggers do), so a node without
 * input ports that has an output counts too, as the node catalog marks triggers.
 */
export function isTriggerNodeSchema(schema: TriggerShape | undefined): boolean {
  if (!schema) return false;
  if (schema.isInput === true) return true;
  return schema.inputs?.length === 0 && (schema.outputs?.length ?? 0) > 0;
}
