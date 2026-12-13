import {
  FlowRepairProblemCode,
  type FlowDocumentValidationDto,
  type ResourceFlowNodeSchemaDto,
} from '@attraccess/react-query-client';
import { flowScopeOf, schemaSupportsOwner, type FlowOwner } from '../flowOwner';

const nameOf = (data: Record<string, unknown>): string | null =>
  [data.label, data.name].find((name): name is string => typeof name === 'string' && name.trim() !== '') ?? null;

/**
 * Adds the nodes the catalogue does not offer for this flow (a door node in the flow of a machine). The API accepts
 * them, because what a resource supports can change; a flow from elsewhere must still not bring them in unnoticed.
 */
export function withUnsupportedNodes(
  validation: FlowDocumentValidationDto,
  schemas: readonly ResourceFlowNodeSchemaDto[] | undefined,
  owner: FlowOwner,
): FlowDocumentValidationDto {
  if (!schemas || !validation.canvas) return validation;
  const known = new Map(schemas.map((schema) => [schema.type as string, schema]));
  const reported = new Set(validation.problems.map((problem) => problem.nodeId));
  const unsupported = validation.canvas.nodes.filter((node) => {
    const schema = known.get(node.type);
    return schema && !reported.has(node.id) && !schemaSupportsOwner(schema, owner);
  });
  return {
    ...validation,
    problems: [
      ...validation.problems,
      ...unsupported.map((node) => ({
        nodeId: node.id,
        nodeName: nameOf(node.data ?? {}),
        nodeType: node.type,
        field: null,
        expression: null,
        code: FlowRepairProblemCode.WRONG_FLOW_KIND,
        details: { scope: flowScopeOf(owner) },
      })),
    ],
  };
}
