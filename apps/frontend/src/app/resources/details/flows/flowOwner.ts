import { useCallback } from 'react';
import { useQueryClient, type QueryClient } from '@tanstack/react-query';
import {
  ApiError,
  FlowLogRecordingDto,
  ResourceFlowResponseDto,
  ResourceFlowSaveDto,
  useDevicesGetFlowsKey,
  UseGetGlobalFlowCanvasKeyFn,
  UseGetGlobalFlowKeyFn,
  UseGetGlobalFlowsLogRecordingStatusKeyFn,
  UseGetFlowLogRecordingStatusKeyFn,
  UseGetResourceFlowCanvasKeyFn,
  UseGetResourceFlowKeyFn,
  useListGlobalFlowsKey,
  useListResourceFlowsKey,
  useGetGlobalFlowCanvas,
  useListGlobalFlowLinkReceivers,
  useListGlobalFlows,
  useListResourceFlows,
  useListResourceFlowLinkReceivers,
  LinkReceiverDto,
  useGetGlobalFlowsLogRecordingStatus,
  useGetGlobalFlowsLogs,
  useGetGlobalFlowNodeSchemas,
  useResolveGlobalFlowNodeSchema,
  useSaveGlobalFlowCanvas,
  useKeepGlobalFlowsLogRecordingAlive,
  useGetFlowLogRecordingStatus,
  useGetNodeSchemas,
  useGetResourceFlowCanvas,
  useGetResourceFlowLogs,
  useResolveNodeSchema,
  useSaveResourceFlowCanvas,
  useKeepFlowLogRecordingAlive,
  ResourceFlowNodeSchemaDto,
  StoppedFlowDto,
  resolveGlobalFlowNodePreview,
  resolveNodePreview,
} from '@attraccess/react-query-client';

/**
 * Which flow is edited and who it belongs to. The editor, node catalogue, log viewer and node forms are the same for
 * both kinds; only the API they talk to differs, and that choice is made here and in `repair/flowRepairApi.ts`.
 */
export type FlowOwner = { kind: 'resource'; resourceId: number; flowId: number } | { kind: 'global'; flowId: number };

export type FlowScope = 'resource' | 'global';

export function flowScopeOf(owner: FlowOwner): FlowScope {
  return owner.kind;
}

/** Stable identity of an owner, for React keys and query keys. */
export function flowOwnerKey(owner: FlowOwner): string {
  return owner.kind === 'resource' ? `resource:${owner.resourceId}:${owner.flowId}` : `global:${owner.flowId}`;
}

/** Whether a node schema may be used in a flow of this owner. */
export function schemaSupportsOwner(schema: ResourceFlowNodeSchemaDto, owner: FlowOwner): boolean {
  if (!schema.supportedFlowScopes?.includes(flowScopeOf(owner))) return false;
  // supportedByResource only describes the resource a flow belongs to, so it is meaningless for global flows.
  return owner.kind === 'global' || schema.supportedByResource;
}

/** Types of the given nodes this owner's flow cannot hold; a node without a schema counts as unsupported. */
export function findUnsupportedNodeTypes(
  nodes: ReadonlyArray<{ type: string }>,
  schemas: ResourceFlowNodeSchemaDto[],
  owner: FlowOwner,
): string[] {
  return nodes
    .filter((node) => {
      const schema = schemas.find((candidate) => candidate.type === node.type);
      return !schema || !schemaSupportsOwner(schema, owner);
    })
    .map((node) => node.type);
}

// The generated hooks are one set per controller. Both sets are always called, the one that does not
// match the owner is disabled; an owner never changes during the lifetime of a mounted component.
const ID_FALLBACK = 0;
const resourceIdOf = (owner: FlowOwner) => (owner.kind === 'resource' ? owner.resourceId : ID_FALLBACK);
const globalFlowIdOf = (owner: FlowOwner) => (owner.kind === 'global' ? owner.flowId : ID_FALLBACK);
export const resourceFlowPathOf = (owner: FlowOwner) => ({
  resourceId: resourceIdOf(owner),
  flowId: owner.kind === 'resource' ? owner.flowId : ID_FALLBACK,
});

export function useFlowCanvasQuery(owner: FlowOwner) {
  const resource = useGetResourceFlowCanvas({ path: resourceFlowPathOf(owner) }, undefined, {
    enabled: owner.kind === 'resource' && owner.resourceId > 0 && owner.flowId > 0,
  });
  const global = useGetGlobalFlowCanvas({ path: { flowId: globalFlowIdOf(owner) } }, undefined, {
    enabled: owner.kind === 'global' && owner.flowId > 0,
  });
  return (owner.kind === 'resource' ? resource : global) as {
    data: ResourceFlowResponseDto | undefined;
    isFetching: boolean;
    isError: boolean;
  };
}

/** The receive nodes this flow can send to; the server leaves out resources the user cannot see. */
export function useFlowLinkReceiversQuery(owner: FlowOwner, enabled = true) {
  const resource = useListResourceFlowLinkReceivers({ path: resourceFlowPathOf(owner) }, undefined, {
    enabled: enabled && owner.kind === 'resource' && owner.resourceId > 0 && owner.flowId > 0,
  });
  const global = useListGlobalFlowLinkReceivers({ path: { flowId: globalFlowIdOf(owner) } }, undefined, {
    enabled: enabled && owner.kind === 'global' && owner.flowId > 0,
  });
  return (owner.kind === 'resource' ? resource : global) as {
    data: LinkReceiverDto[] | undefined;
    isLoading: boolean;
    isError: boolean;
    refetch: () => unknown;
  };
}

/** The flows of the owner (a resource's flows, or the global flows): what the log filter offers. */
export function useOwnerFlowsQuery(owner: FlowOwner, enabled = true) {
  const resource = useListResourceFlows({ path: { resourceId: resourceIdOf(owner) } }, undefined, {
    enabled: enabled && owner.kind === 'resource' && owner.resourceId > 0,
  });
  const global = useListGlobalFlows({}, undefined, { enabled: enabled && owner.kind === 'global' });
  return (owner.kind === 'resource' ? resource : global) as {
    data: Array<{ id: number; name: string; enabled: boolean; stopped: StoppedFlowDto | null }> | undefined;
    isError: boolean;
  };
}

/** Where a flow is edited. */
export function flowEditorPath(flow: { resourceId: number | null; flowId: number }): string {
  return flow.resourceId === null
    ? `/devices/flows/${flow.flowId}`
    : `/resources/${flow.resourceId}/flows/${flow.flowId}`;
}

export function useFlowNodeSchemasQuery(owner: FlowOwner) {
  const resource = useGetNodeSchemas({ path: { resourceId: resourceIdOf(owner) } }, undefined, {
    enabled: owner.kind === 'resource',
  });
  const global = useGetGlobalFlowNodeSchemas({}, undefined, {
    enabled: owner.kind === 'global',
  });
  return (owner.kind === 'resource' ? resource : global) as {
    data: ResourceFlowNodeSchemaDto[] | undefined;
    isLoading: boolean;
    isError: boolean;
  };
}

/** Asks again for everything that depends on the nodes of a flow or on whether it is stopped. */
export function refreshFlowCanvas(queryClient: Pick<QueryClient, 'invalidateQueries'>, owner: FlowOwner): void {
  const path = { flowId: owner.flowId };
  const keys: unknown[][] =
    owner.kind === 'resource'
      ? [
          UseGetResourceFlowCanvasKeyFn({ path: resourceFlowPathOf(owner) }),
          UseGetResourceFlowKeyFn({ path: resourceFlowPathOf(owner) }),
          [useListResourceFlowsKey],
        ]
      : [UseGetGlobalFlowCanvasKeyFn({ path }), UseGetGlobalFlowKeyFn({ path }), [useListGlobalFlowsKey]];
  for (const queryKey of [...keys, [useDevicesGetFlowsKey]]) void queryClient.invalidateQueries({ queryKey });
}

export function useSaveFlowCanvas(
  owner: FlowOwner,
  options: { onSuccess?: () => void; onError?: (error: ApiError) => void },
) {
  const queryClient = useQueryClient();
  const onSuccess = () => {
    refreshFlowCanvas(queryClient, owner);
    options.onSuccess?.();
  };
  const onError = (error: unknown) => options.onError?.(error as ApiError);
  const resource = useSaveResourceFlowCanvas(undefined, { onSuccess, onError });
  const global = useSaveGlobalFlowCanvas(undefined, { onSuccess, onError });
  const active = owner.kind === 'resource' ? resource : global;

  const save = useCallback(
    (requestBody: ResourceFlowSaveDto) => {
      if (owner.kind === 'resource') resource.mutate({ path: resourceFlowPathOf(owner), body: requestBody });
      else global.mutate({ path: { flowId: owner.flowId }, body: requestBody });
    },
    [owner, resource, global],
  );
  return { save, isError: active.isError, isPending: active.isPending };
}

/** Resolves a dynamic (plugin) node schema for a node configuration. */
export function useResolveFlowNodeSchema(owner: FlowOwner) {
  const resource = useResolveNodeSchema<ResourceFlowNodeSchemaDto>();
  const global = useResolveGlobalFlowNodeSchema<ResourceFlowNodeSchemaDto>();
  const resourceMutate = resource.mutateAsync;
  const globalMutate = global.mutateAsync;
  return useCallback(
    (nodeType: string, config: Record<string, unknown>) =>
      owner.kind === 'resource'
        ? resourceMutate({ path: { ...resourceFlowPathOf(owner), nodeType }, body: { config } })
        : globalMutate({ path: { flowId: owner.flowId, nodeType }, body: { config } }),
    [owner, resourceMutate, globalMutate],
  );
}

export function resolveFlowNodePreview(owner: FlowOwner, nodeType: string, config: Record<string, unknown>) {
  return owner.kind === 'resource'
    ? resolveNodePreview({
        path: { ...resourceFlowPathOf(owner), nodeType },
        body: { config },
        throwOnError: true,
      }).then(({ data }) => data)
    : resolveGlobalFlowNodePreview({
        path: { flowId: owner.flowId, nodeType },
        body: { config },
        throwOnError: true,
      }).then(({ data }) => data);
}

/**
 * Recording status and buffered logs of the log viewer. One recording covers all flows of the owner (a resource's flows,
 * or the global flows), so a run that crosses a link stays in one log; the viewer filters by flow. Reading them never
 * starts or extends a recording.
 */
export function useFlowLogRecording(owner: FlowOwner, opts: { isOpen: boolean }) {
  const refetchInterval = opts.isOpen ? 10_000 : false;
  const resourceStatus = useGetFlowLogRecordingStatus({ path: { resourceId: resourceIdOf(owner) } }, undefined, {
    enabled: owner.kind === 'resource',
    refetchInterval,
  });
  const globalStatus = useGetGlobalFlowsLogRecordingStatus({}, undefined, {
    enabled: owner.kind === 'global',
    refetchInterval,
  });
  const recording = (owner.kind === 'resource' ? resourceStatus.data : globalStatus.data) as
    FlowLogRecordingDto | undefined;
  const isRecording = recording?.isRecording ?? false;
  const logsEnabled = opts.isOpen && isRecording;

  // The generated key defaults to [{ id }]; startedAt makes it per-recording.
  const resourceLogs = useGetResourceFlowLogs(
    { path: { resourceId: resourceIdOf(owner) } },
    [{ resourceId: resourceIdOf(owner) }, recording?.startedAt],
    { enabled: owner.kind === 'resource' && logsEnabled, refetchInterval: false, staleTime: Infinity },
  );
  const globalLogs = useGetGlobalFlowsLogs({}, [{ global: true }, recording?.startedAt], {
    enabled: owner.kind === 'global' && logsEnabled,
    refetchInterval: false,
    staleTime: Infinity,
  });
  const logs = (owner.kind === 'resource' ? resourceLogs.data : globalLogs.data)?.logs;

  return { recording, isRecording, logs };
}

/**
 * Starts or extends the owner's flow log recording. The response goes straight into the recording status
 * cache, so the log viewer shows the new state without another request. Failures are silent: the caller
 * simply tries again on its next renewal.
 */
export function useKeepFlowLogRecordingAliveRequest(owner: FlowOwner): () => void {
  const queryClient = useQueryClient();
  const onSuccess = useCallback(
    (status: FlowLogRecordingDto) => {
      const queryKey =
        owner.kind === 'resource'
          ? UseGetFlowLogRecordingStatusKeyFn({ path: { resourceId: owner.resourceId } })
          : UseGetGlobalFlowsLogRecordingStatusKeyFn();
      // A status request still in flight (e.g. a refetch on window focus) was answered before this renewal
      // and would overwrite the newer state.
      void queryClient.cancelQueries({ queryKey });
      queryClient.setQueryData(queryKey, status);
    },
    [owner, queryClient],
  );
  const resource = useKeepFlowLogRecordingAlive<FlowLogRecordingDto>(undefined, { onSuccess });
  const global = useKeepGlobalFlowsLogRecordingAlive<FlowLogRecordingDto>(undefined, { onSuccess });
  const resourceMutate = resource.mutate;
  const globalMutate = global.mutate;

  return useCallback(() => {
    if (owner.kind === 'resource') resourceMutate({ path: { resourceId: owner.resourceId } });
    else globalMutate({});
  }, [owner, resourceMutate, globalMutate]);
}
