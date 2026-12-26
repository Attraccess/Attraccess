import {
  FlowVariableDto,
  useListGlobalFlowVariables,
  useListResourceFlowVariables,
} from '@attraccess/react-query-client';
import type { FlowOwner } from '../flowOwner';

const NONE = 0;

/**
 * The variables a flow sees (its own, its resource's and the global ones), read through the routes of the flow's owner.
 * Both generated list hooks are called; the one that does not match the owner is disabled, and both are without an
 * owner.
 */
export function useFlowOwnerVariableList(owner: FlowOwner | undefined, enabled: boolean) {
  const resourceId = owner?.kind === 'resource' ? owner.resourceId : NONE;
  const flowId = owner?.flowId ?? NONE;
  const resourceList = useListResourceFlowVariables({ path: { resourceId, flowId } }, undefined, {
    enabled: enabled && owner?.kind === 'resource',
  });
  const globalList = useListGlobalFlowVariables({ path: { flowId } }, undefined, {
    enabled: enabled && owner?.kind === 'global',
  });
  const list = owner?.kind === 'resource' ? resourceList : globalList;
  return {
    variables: list.data as FlowVariableDto[] | undefined,
    /** The query's state, for a load error that stays during its retry. */
    query: list,
  };
}
