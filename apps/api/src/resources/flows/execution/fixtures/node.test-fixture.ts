import { FlowNodeRecord, ResourceFlowNodeType } from '@attraccess/application-models';

// Helper to create a node
export function createNode(partial: Partial<FlowNodeRecord>): FlowNodeRecord {
  const resourceId = partial.resourceId === undefined ? 1 : partial.resourceId;
  return {
    id: 'node-' + Math.random().toString(36).slice(2, 8),
    type: ResourceFlowNodeType.INPUT_BUTTON,
    position: { x: 0, y: 0 },
    data: {},
    createdAt: new Date(),
    updatedAt: new Date(),
    resourceId,
    ...partial,
    // Without one of its own, a resource's node belongs to that resource's one flow.
    flowId: partial.flowId ?? 1000 + (resourceId ?? 0),
  } as unknown as FlowNodeRecord;
}
