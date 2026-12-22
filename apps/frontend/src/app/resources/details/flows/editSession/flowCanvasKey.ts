import { UseGetGlobalFlowCanvasKeyFn, UseGetResourceFlowCanvasKeyFn } from '@attraccess/react-query-client';
import type { FlowOwner } from '../flowOwner';

/** The query key of the saved canvas of a flow, as `useFlowCanvasQuery` reads it. */
export function flowCanvasKey(owner: FlowOwner): unknown[] {
  return owner.kind === 'resource'
    ? UseGetResourceFlowCanvasKeyFn({ path: { resourceId: owner.resourceId, flowId: owner.flowId } })
    : UseGetGlobalFlowCanvasKeyFn({ path: { flowId: owner.flowId } });
}
