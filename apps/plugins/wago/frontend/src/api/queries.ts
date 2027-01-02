import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  changeControllerConnection,
  getControllerManagement,
  retryControllerSoftware,
  type ConnectionChange,
  type ControllerManagement,
  discoverControllers,
  getDraft,
  getSettings,
  getSetup,
  listConfigurationRevisions,
  listControllers,
  listMqttServers,
  listSetups,
  removeController,
  restoreConfigurationRevision,
  retrySetup,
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
  /** The front panel's unapplied changes, kept across tab switches. */
  workingCopy: (controllerId: number) => ['wago', 'front-panel-working-copy', controllerId] as const,
  setups: ['wago', 'setups'] as const,
  setup: (id: number) => ['wago', 'setup', id] as const,
  discovery: (range: string) => ['wago', 'discovery', range] as const,
  management: (controllerId: number) => ['wago', 'management', controllerId] as const,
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

/** Loads an earlier version as the unapplied changes of the front panel. */
export function useRestoreRevisionMutation(controllerId: number) {
  const client = useQueryClient();
  return useMutation({
    mutationFn: (revision: number) => restoreConfigurationRevision(controllerId, revision),
    onSuccess: async (draft) => {
      // A refetch that started before the restore would bring the older draft back.
      await client.cancelQueries({ queryKey: queryKeys.draft(controllerId) });
      client.setQueryData(queryKeys.draft(controllerId), draft);
      client.removeQueries({ queryKey: queryKeys.workingCopy(controllerId), exact: true });
    },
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

/** An update or a connection change runs; the server refuses anything else meanwhile. */
export const isManagementBusy = (management: ControllerManagement | undefined) =>
  management?.software.state === 'updating' || management?.connection.state === 'changing';

/** Software, connection and access of a claimed controller; polled faster while one of them changes. */
export function useManagementQuery(controllerId: number, enabled: boolean) {
  return useQuery({
    queryKey: queryKeys.management(controllerId),
    queryFn: () => getControllerManagement(controllerId),
    enabled,
    refetchInterval: (query) => (isManagementBusy(query.state.data) ? 3_000 : 15_000),
  });
}

export function useRetrySoftwareMutation(controllerId: number) {
  const client = useQueryClient();
  return useMutation({
    mutationFn: () => retryControllerSoftware(controllerId),
    onSettled: () => client.invalidateQueries({ queryKey: queryKeys.management(controllerId) }),
  });
}

export function useChangeConnectionMutation(controllerId: number) {
  const client = useQueryClient();
  return useMutation({
    mutationFn: (change: ConnectionChange) => changeControllerConnection(controllerId, change),
    onSettled: () => client.invalidateQueries({ queryKey: queryKeys.management(controllerId) }),
  });
}

export function useRemoveControllerMutation() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({ id, force }: { id: number; force?: boolean }) => removeController(id, force),
    onSuccess: async (_result, { id }) => {
      // The controller is gone: drop its status instead of refetching a 404.
      queryClient.removeQueries({ queryKey: queryKeys.management(id) });
      await queryClient.invalidateQueries({ queryKey: queryKeys.controllers });
      await queryClient.invalidateQueries({ queryKey: queryKeys.setups });
    },
  });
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
