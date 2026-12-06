import { useMemo } from 'react';
import { useQueries, type UseQueryResult } from '@tanstack/react-query';
import {
  UseGetGlobalFlowCanvasKeyFn,
  UseGetResourceFlowCanvasKeyFn,
  getGlobalFlowCanvas,
  getResourceFlowCanvas,
  type ResourceFlowNodeDto,
  type ResourceFlowResponseDto,
} from '@attraccess/react-query-client';
import type { FlowOwner } from '../flowOwner';

/**
 * Only the canvases, kept by reference: the observer shares the combined array structurally, so it stays the same
 * array until a canvas changes.
 */
const canvasesOf = (results: UseQueryResult<ResourceFlowResponseDto | undefined>[]) =>
  results.map((result) => result.data);

/**
 * The nodes of the given flows by node id, so entries of other flows (shown when the log filter covers them) get their
 * node's title. Node ids are unique across flows. The canvases share their cache with the editor.
 */
export function useNodesOfFlows(owner: FlowOwner, flowIds: number[]): Map<string, ResourceFlowNodeDto> {
  const canvases = useQueries({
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
    combine: canvasesOf,
  });
  // One map per set of canvases: the log list memoises on it.
  return useMemo(
    () => new Map(canvases.flatMap((canvas) => canvas?.nodes ?? []).map((node) => [node.id, node])),
    [canvases],
  );
}
