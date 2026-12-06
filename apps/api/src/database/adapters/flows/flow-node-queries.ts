import { ResourceFlowEdge, ResourceFlowNode } from '@attraccess/database-entities';
import { EntityManager, FindOperator, FindOptionsWhere } from 'typeorm';

// Disabled flows never match any of these. Nodes of resource flows and of global flows are told apart by the flow's
// scope, never by `flowId`, which every node has.

/**
 * Oldest flow first, then top to bottom and left to right. Without it the database returns nodes in the order they
 * were last written, so renaming a flow would reorder its resource's buttons.
 */
export const NODE_ORDER = { flowId: 'ASC', position: { y: 'ASC', x: 'ASC' }, id: 'ASC' } as const;

/** Nodes and edges of all flows of a resource, switched off or not. The first matching node of a meter counts. */
export async function findAllResourceFlowParts(manager: EntityManager, resourceId: number) {
  // One after the other: a transaction has a single connection.
  const nodes = await manager.find(ResourceFlowNode, { where: { resourceId }, order: NODE_ORDER });
  const edges = await manager.find(ResourceFlowEdge, { where: { resourceId } });
  return { nodes, edges };
}

/** Trigger nodes of enabled global flows. */
export function enabledGlobalNodesWhere(type: string): FindOptionsWhere<ResourceFlowNode> {
  return { type: type as ResourceFlowNode['type'], flow: { enabled: true, scope: 'global' } };
}

/** Nodes of enabled resource flows; of every resource when `resourceId` is not given. */
export function enabledResourceNodesWhere(
  type: string,
  resourceId?: number | FindOperator<number>,
): FindOptionsWhere<ResourceFlowNode> {
  return {
    type: type as ResourceFlowNode['type'],
    ...(resourceId !== undefined ? { resourceId } : {}),
    flow: { enabled: true, scope: 'resource' },
  };
}

/** Trigger nodes of the enabled flows of every resource plus those of enabled global flows, in one query. */
export function resourceAndGlobalNodesWhere(type: string): FindOptionsWhere<ResourceFlowNode>[] {
  return [enabledResourceNodesWhere(type), enabledGlobalNodesWhere(type)];
}

/** The nodes of the resource's enabled flows plus the matching nodes of enabled global flows, in one query. */
export function resourceOwnAndGlobalNodesWhere(resourceId: number, type: string): FindOptionsWhere<ResourceFlowNode>[] {
  return [enabledResourceNodesWhere(type, resourceId), enabledGlobalNodesWhere(type)];
}
