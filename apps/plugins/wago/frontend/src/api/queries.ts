import { FLOW_NODE_PREVIEW_QUERY_KEY, PluginApiError } from '@attraccess/plugins-frontend-sdk';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type { ControllerRemovalInfo } from './client';
import {
  acknowledgeConfigurationRejection,
  discoverControllers,
  getDraft,
  getSettings,
  getSetup,
  listConfigurationRevisions,
  listControllers,
  listMqttServers,
  listSetups,
  previewConfigurationRevision,
  removeController,
  getControllerRemoval,
  confirmManualRevocation,
  retrySetup,
  rollbackConfiguration,
  setSettings,
  stopSetup,
} from './client';
import { useWagoLiveQuery } from './live-updates';

export const queryKeys = {
  controllers: ['wago', 'controllers'] as const,
  settings: ['wago', 'settings'] as const,
  mqttServers: ['mqtt', 'servers'] as const,
  draft: (controllerId: number) => ['wago', 'configuration-draft', controllerId] as const,
  revisions: (controllerId: number) => ['wago', 'configuration-revisions', controllerId] as const,
  setups: ['wago', 'setups'] as const,
  setup: (id: number) => ['wago', 'setup', id] as const,
  discovery: (range: string) => ['wago', 'discovery', range] as const,
  controllerRemoval: (controllerId: number) => ['wago', 'controller-removal', controllerId] as const,
};

export function useSettingsQuery() {
  return useQuery({
    queryKey: queryKeys.settings,
    queryFn: getSettings,
  });
}

export function useUpdateSettingsMutation() {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: setSettings,
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: queryKeys.settings });
    },
  });
}

export function useConfigurationActions(controllerId: number) {
  const client = useQueryClient();
  const refresh = async () => {
    await Promise.all([
      client.invalidateQueries({ queryKey: queryKeys.revisions(controllerId) }),
      client.invalidateQueries({ queryKey: queryKeys.draft(controllerId) }),
      client.invalidateQueries({ queryKey: FLOW_NODE_PREVIEW_QUERY_KEY }),
    ]);
  };
  const preview = useMutation({
    mutationFn: (revision: number) => previewConfigurationRevision(controllerId, revision),
  });
  const acknowledgeRejection = useMutation({
    mutationFn: ({
      revision,
      contentHash,
      reportedAt,
    }: {
      revision: number;
      contentHash: string;
      reportedAt: string;
    }) => acknowledgeConfigurationRejection(controllerId, revision, contentHash, reportedAt),
    onSuccess: refresh,
  });
  const rollback = useMutation({
    mutationFn: ({
      revision,
      force,
      sourceHash,
      currentHash,
      draftHash,
    }: {
      revision: number;
      force: boolean;
      sourceHash: string;
      currentHash: string | null;
      draftHash: string;
    }) => rollbackConfiguration(controllerId, revision, force, sourceHash, currentHash, draftHash),
    onSettled: refresh,
  });
  return { preview, acknowledgeRejection, rollback };
}

export function useConfigurationRevisionPreviewQuery(controllerId: number, revision: number, enabled: boolean) {
  return useQuery({
    queryKey: [...queryKeys.revisions(controllerId), 'preview', revision],
    queryFn: () => previewConfigurationRevision(controllerId, revision),
    enabled,
  });
}

export function useConfigurationRevisionsQuery(controllerId: number, offset: number) {
  useWagoLiveQuery(
    [...queryKeys.revisions(controllerId), offset],
    'configuration-revisions',
    `${controllerId}:${offset}`,
  );
  return useQuery({
    queryKey: [...queryKeys.revisions(controllerId), offset],
    queryFn: () => listConfigurationRevisions(controllerId, offset),
  });
}

export function useControllersQuery() {
  useWagoLiveQuery(queryKeys.controllers, 'controllers');
  return useQuery({
    queryKey: queryKeys.controllers,
    queryFn: listControllers,
  });
}

export function useDraftQuery(controllerId: number | null) {
  return useQuery({
    queryKey: queryKeys.draft(controllerId ?? 0),
    queryFn: () => getDraft(controllerId ?? 0),
    enabled: controllerId !== null,
  });
}

export function useMqttServersQuery() {
  return useQuery({
    queryKey: queryKeys.mqttServers,
    queryFn: listMqttServers,
  });
}

/**
 * What removing the controller needs done by hand on its broker. The removal dialogs fetch it when they open; the
 * drawer only reads it (`enabled: false`), because the check may probe the broker. A 4xx is not retried.
 */
export function useControllerRemovalQuery(controllerId: number | null, { enabled = true }: { enabled?: boolean } = {}) {
  return useQuery({
    queryKey: queryKeys.controllerRemoval(controllerId ?? 0),
    queryFn: () => getControllerRemoval(controllerId ?? 0),
    enabled: enabled && controllerId !== null,
    // Each fetch may probe the broker; the dialog fetches when it opens and after a refused removal.
    refetchOnWindowFocus: false,
    retry: (failureCount, error) =>
      !(error instanceof PluginApiError && error.status >= 400 && error.status < 500) && failureCount < 3,
  });
}

function useRemovalMutation<Variables extends { id: number }>(mutationFn: (variables: Variables) => Promise<void>) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn,
    onSuccess: async (_result, { id }) => {
      await queryClient.invalidateQueries({ queryKey: queryKeys.controllers });
      await queryClient.invalidateQueries({ queryKey: queryKeys.setups });
      // The controller is gone: drop its removal info instead of refetching a 404.
      queryClient.removeQueries({ queryKey: queryKeys.controllerRemoval(id) });
    },
  });
}

export function useRemoveControllerMutation() {
  return useRemovalMutation(({ id, force }: { id: number; force?: boolean }) => removeController(id, force));
}

export function useConfirmManualRevocationMutation() {
  return useRemovalMutation(
    ({ id, force, credentials }: { id: number; force: boolean; credentials: ControllerRemovalInfo['credentials'] }) =>
      confirmManualRevocation(id, force, credentials),
  );
}

/** Searches the server's networks once; `again` runs it anew. */
export function useDiscoveryQuery(range: string) {
  return useQuery({
    queryKey: queryKeys.discovery(range),
    queryFn: ({ signal }) => discoverControllers(window.location.hostname, range, signal),
    gcTime: 0,
    staleTime: Infinity,
    refetchOnWindowFocus: false,
    retry: false,
  });
}

export function useSetupsQuery() {
  useWagoLiveQuery(queryKeys.setups, 'setups');
  return useQuery({ queryKey: queryKeys.setups, queryFn: listSetups });
}

export function useSetupQuery(id: number) {
  useWagoLiveQuery(queryKeys.setup(id), 'setup', String(id));
  return useQuery({ queryKey: queryKeys.setup(id), queryFn: () => getSetup(id), retry: false });
}

function useSetupMutation<Result>(id: number, mutationFn: (id: number) => Promise<Result>) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: () => mutationFn(id),
    onSettled: async () => {
      await queryClient.invalidateQueries({ queryKey: queryKeys.setup(id) });
      await queryClient.invalidateQueries({ queryKey: queryKeys.setups });
    },
  });
}

export const useRetrySetupMutation = (id: number) => useSetupMutation(id, retrySetup);

export const useStopSetupMutation = (id: number) => useSetupMutation(id, stopSetup);
