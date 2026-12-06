import { useCallback } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import {
  UseGetButtonsKeyFn,
  UseGetResourceFlowKeyFn,
  UseGetSharedMachineFlowWarningsKeyFn,
  useListResourceFlowsKey,
} from '@attraccess/react-query-client';

/**
 * Reloads what depends on a resource's flows after one was created, changed or deleted: the list, the flow itself,
 * the buttons of enabled flows and the shared-machine warnings. Used by the flows list, the flow editor page and the
 * details modal.
 */
export function useRefreshResourceFlows(resourceId: number) {
  const queryClient = useQueryClient();
  return useCallback(
    (flowId?: number) => {
      void queryClient.invalidateQueries({ queryKey: [useListResourceFlowsKey] });
      void queryClient.invalidateQueries({ queryKey: UseGetButtonsKeyFn({ path: { resourceId } }) });
      void queryClient.invalidateQueries({
        queryKey: UseGetSharedMachineFlowWarningsKeyFn({ path: { resourceId } }),
      });
      if (flowId !== undefined) {
        void queryClient.invalidateQueries({
          queryKey: UseGetResourceFlowKeyFn({ path: { resourceId, flowId } }),
        });
      }
    },
    [queryClient, resourceId],
  );
}
