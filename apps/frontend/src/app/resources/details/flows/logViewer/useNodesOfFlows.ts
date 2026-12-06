import { useQueries } from '@tanstack/react-query';
import {
  UseGetGlobalFlowCanvasKeyFn,
  UseGetResourceFlowCanvasKeyFn,
  getGlobalFlowCanvas,
  getResourceFlowCanvas,
  type ResourceFlowNodeDto,
} from '@attraccess/react-query-client';
import type { FlowOwner } from '../flowOwner';

/**
 * The nodes of the given flows by node id, so entries of other flows (shown when the log filter covers them) get their
 * node's title. Node ids are unique across flows. The canvases share their cache with the editor.
 */
export function useNodesOfFlows(owner: FlowOwner, flowIds: number[]): Map<string, ResourceFlowNodeDto> {
  const results = useQueries({
    queries: flowIds.map((flowId) => ({
      queryKey:
        owner.kind === 'resource'
          ? UseGetResourceFlowCanvasKeyFn({ path: { resourceId: owner.resourceId, flowId } })
          : UseGetGlobalFlowCanvasKeyFn({ path: { flowId } }),
      queryFn: async () =>
        (owner.kind === 'resource'
          ? await getResourceFlowCanvas({ path: { resourceId: owner.resourceId, flowId }, throwOnError: true })
          : await getGlobalFlowCanvas({ path: { flowId }, throwOnError: true })
        ).data,
      staleTime: 60_000,
    })),
  });
  const nodes = results.flatMap((result) => result.data?.nodes ?? []);
  return new Map(nodes.map((node) => [node.id, node]));
}
