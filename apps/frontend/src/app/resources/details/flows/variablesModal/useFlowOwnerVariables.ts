import { useCallback } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import {
  ApiError,
  ResourceFlowVariableScope,
  UseListGlobalFlowVariablesKeyFn,
  UseListResourceFlowVariablesKeyFn,
  useDeleteGlobalFlowVariable,
  useDeleteResourceFlowVariable,
  useUpsertGlobalFlowVariable,
  useUpsertResourceFlowVariable,
} from '@attraccess/react-query-client';
import type { FlowOwner } from '../flowOwner';
import { useFlowOwnerVariableList } from './useFlowOwnerVariableList';

interface Callbacks {
  onSaved: () => void;
  onDeleted: () => void;
  onError: (error: ApiError) => void;
}

const NONE = 0;

/**
 * The variables a flow sees (its own, its resource's and the global ones) and the calls to change them, through the
 * routes of the flow's owner. For reading only, use `useFlowOwnerVariableList`.
 */
export function useFlowOwnerVariables(owner: FlowOwner, enabled: boolean, callbacks: Callbacks) {
  const queryClient = useQueryClient();
  const resourceId = owner.kind === 'resource' ? owner.resourceId : NONE;
  const resourcePath = { resourceId, flowId: owner.flowId };
  const globalPath = { flowId: owner.flowId };

  const list = useFlowOwnerVariableList(owner, enabled);

  const invalidate = useCallback(() => {
    void queryClient.invalidateQueries({
      queryKey:
        owner.kind === 'resource'
          ? UseListResourceFlowVariablesKeyFn({ path: { resourceId: owner.resourceId, flowId: owner.flowId } })
          : UseListGlobalFlowVariablesKeyFn({ path: { flowId: owner.flowId } }),
    });
  }, [queryClient, owner]);

  const onError = (error: unknown) => callbacks.onError(error as ApiError);
  const resourceUpsert = useUpsertResourceFlowVariable(undefined, {
    onSuccess: () => {
      invalidate();
      callbacks.onSaved();
    },
    onError,
  });
  const globalUpsert = useUpsertGlobalFlowVariable(undefined, {
    onSuccess: () => {
      invalidate();
      callbacks.onSaved();
    },
    onError,
  });
  const resourceRemove = useDeleteResourceFlowVariable(undefined, {
    onSuccess: () => {
      invalidate();
      callbacks.onDeleted();
    },
    onError,
  });
  const globalRemove = useDeleteGlobalFlowVariable(undefined, {
    onSuccess: () => {
      invalidate();
      callbacks.onDeleted();
    },
    onError,
  });

  const upsertResource = resourceUpsert.mutate;
  const upsertGlobal = globalUpsert.mutate;
  const removeResource = resourceRemove.mutateAsync;
  const removeGlobal = globalRemove.mutateAsync;

  const save = useCallback(
    (scope: ResourceFlowVariableScope, key: string, value: unknown) => {
      const body = { value: value as never };
      if (owner.kind === 'resource') upsertResource({ path: { ...resourcePath, scope, key }, body });
      else upsertGlobal({ path: { ...globalPath, scope, key }, body });
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [owner, upsertResource, upsertGlobal],
  );
  const remove = useCallback(
    (scope: ResourceFlowVariableScope, key: string) =>
      owner.kind === 'resource'
        ? removeResource({ path: { ...resourcePath, scope, key } })
        : removeGlobal({ path: { ...globalPath, scope, key } }),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [owner, removeResource, removeGlobal],
  );

  return {
    ...list,
    save,
    remove,
    isSaving: owner.kind === 'resource' ? resourceUpsert.isPending : globalUpsert.isPending,
  };
}
