import { useCallback } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import {
  FlowDocumentValidationDto,
  FlowRepairDto,
  FlowRepairPromptRequestDto,
  useCreateGlobalFlowRepairPrompt,
  useCreateResourceFlowRepairPrompt,
  useDiscardGlobalFlowRepair,
  useDiscardResourceFlowRepair,
  useGetGlobalFlowRepair,
  useGetResourceFlowRepair,
  useValidateGlobalFlowDocument,
  useValidateResourceFlowDocument,
} from '@attraccess/react-query-client';
import { refreshFlowCanvas, resourceFlowPathOf, useFlowNodeSchemasQuery, type FlowOwner } from '../flowOwner';
import { withUnsupportedNodes } from './withUnsupportedNodes';

// As in `flowOwner.ts`: one set of generated hooks per kind of flow, the one that does not match the owner stays idle.

/** The flow as it was when the update stopped it, and what is wrong with it. */
export function useFlowRepairQuery(owner: FlowOwner, enabled: boolean) {
  const resource = useGetResourceFlowRepair({ path: resourceFlowPathOf(owner) }, undefined, {
    enabled: enabled && owner.kind === 'resource',
  });
  const global = useGetGlobalFlowRepair({ path: { flowId: owner.flowId } }, undefined, {
    enabled: enabled && owner.kind === 'global',
  });
  return (owner.kind === 'resource' ? resource : global) as {
    data: FlowRepairDto | undefined;
    isError: boolean;
    isFetching: boolean;
    refetch: () => unknown;
  };
}

/** Checks the text of a flow for this owner. Nothing is saved. */
export function useCheckFlowDocument(owner: FlowOwner) {
  const { mutateAsync: validateResource } = useValidateResourceFlowDocument<FlowDocumentValidationDto>();
  const { mutateAsync: validateGlobal } = useValidateGlobalFlowDocument<FlowDocumentValidationDto>();
  const { data: schemas } = useFlowNodeSchemasQuery(owner);

  return useCallback(
    async (document: string): Promise<FlowDocumentValidationDto> => {
      const body = { document, flowId: owner.flowId };
      const validation =
        owner.kind === 'resource'
          ? await validateResource({ path: { resourceId: owner.resourceId }, body })
          : await validateGlobal({ body });
      return withUnsupportedNodes(validation, schemas, owner);
    },
    [owner, schemas, validateResource, validateGlobal],
  );
}

/** Asks for the text to copy into an AI chat. */
export function useCreateFlowRepairPrompt(owner: FlowOwner) {
  const { mutateAsync: createForResource } = useCreateResourceFlowRepairPrompt<{ prompt: string }>();
  const { mutateAsync: createForGlobal } = useCreateGlobalFlowRepairPrompt<{ prompt: string }>();

  return useCallback(
    async (body: FlowRepairPromptRequestDto): Promise<string> => {
      const { prompt } =
        owner.kind === 'resource'
          ? await createForResource({ path: { resourceId: owner.resourceId }, body })
          : await createForGlobal({ body });
      return prompt;
    },
    [owner, createForResource, createForGlobal],
  );
}

/** Deletes the stopped flow's nodes for good; the flow is empty and runs again. */
export function useDiscardFlowRepair(owner: FlowOwner) {
  const queryClient = useQueryClient();
  const { mutateAsync: discardResource } = useDiscardResourceFlowRepair();
  const { mutateAsync: discardGlobal } = useDiscardGlobalFlowRepair();

  return useCallback(async () => {
    if (owner.kind === 'resource') await discardResource({ path: resourceFlowPathOf(owner) });
    else await discardGlobal({ path: { flowId: owner.flowId } });
    refreshFlowCanvas(queryClient, owner);
  }, [owner, queryClient, discardResource, discardGlobal]);
}
