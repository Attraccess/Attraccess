import { ResourceFlowEdge, ResourceFlowNode } from '@attraccess/database-entities';
import type { MeteringDefinitionFlow } from '@attraccess/application-models';
import { EntityManager, FindOperator, FindOptionsWhere, Raw } from 'typeorm';

// Disabled flows never match any of these, and neither do paused ones (someone edits them, see the edit lease). Nodes of resource flows and of global flows are told apart by the flow's
// scope, never by `flowId`, which every node has.

/**
 * Oldest flow first, then top to bottom and left to right. Without it the database returns nodes in the order they
 * were last written, so renaming a flow would reorder its resource's buttons.
 */
export const NODE_ORDER = { flowId: 'ASC', position: { y: 'ASC', x: 'ASC' }, id: 'ASC' } as const;

/** Nodes and edges of all flows of a resource, switched off or not. The first matching node of a meter counts. */
export async function findResourceDefinitionFlow(
  manager: EntityManager,
  resourceId: number,
): Promise<MeteringDefinitionFlow> {
  // One after the other: a transaction has a single connection.
  const nodes = await manager.find(ResourceFlowNode, {
    where: { resourceId },
    relations: { flow: true },
    order: NODE_ORDER,
  });
  const edges = await manager.find(ResourceFlowEdge, { where: { resourceId } });
  return {
    allNodes: nodes.map((node) => ({
      id: node.id,
      type: node.type,
      data: node.data ?? null,
      flowEnabled: node.flow?.enabled ?? true,
    })),
    edges: edges.map((edge) => ({ source: edge.source, target: edge.target })),
  };
}

/** A flow nobody edits right now: its edit lease is unset or has run out. */
export function notPaused(now = new Date()) {
  return Raw<Date | null>((column) => `(${column} IS NULL OR ${column} <= :pausedAt)`, { pausedAt: now });
}

/** The same as SQL for a query builder; `:pausedAt` must be set. */
export const NOT_PAUSED_SQL = (alias: string) =>
  `("${alias}"."editLeaseUntil" IS NULL OR "${alias}"."editLeaseUntil" <= :pausedAt)`;

/** Trigger nodes of enabled global flows. */
export function enabledGlobalNodesWhere(type: string): FindOptionsWhere<ResourceFlowNode> {
  return {
    type: type as ResourceFlowNode['type'],
    flow: { enabled: true, scope: 'global', editLeaseUntil: notPaused() },
  };
}

/** Nodes of enabled resource flows; of every resource when `resourceId` is not given. */
export function enabledResourceNodesWhere(
  type: string,
  resourceId?: number | FindOperator<number>,
): FindOptionsWhere<ResourceFlowNode> {
  return {
    type: type as ResourceFlowNode['type'],
    ...(resourceId !== undefined ? { resourceId } : {}),
    flow: { enabled: true, scope: 'resource', editLeaseUntil: notPaused() },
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
