import { FLOW_NODE_PREVIEW_QUERY_KEY, PluginApiError } from '@attraccess/plugins-frontend-sdk';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type { ClaimControllerInput, ControllerRemovalInfo, CreateCommissioningSessionInput } from './client';
import {
  acknowledgeConfigurationRejection,
  claimController,
  confirmCommissioningHostKey,
  createCommissioningSession,
  deliverCommissioningSession,
  getDraft,
  getSettings,
  listCommissioningSessions,
  listConfigurationRevisions,
  listControllers,
  listMqttServers,
  previewConfigurationRevision,
  recoverCommissioningSession,
  removeCommissioningSession,
  removeController,
  getControllerRemoval,
  confirmManualRevocation,
  restartCommissioningEnrollment,
  revokeCommissioningSession,
  rollbackConfiguration,
  setSettings,
} from './client';
import { useWagoLiveQuery } from './live-updates';

export const queryKeys = {
  controllers: ['wago', 'controllers'] as const,
  settings: ['wago', 'settings'] as const,
  mqttServers: ['mqtt', 'servers'] as const,
  draft: (controllerId: number) => ['wago', 'configuration-draft', controllerId] as const,
  revisions: (controllerId: number) => ['wago', 'configuration-revisions', controllerId] as const,
  commissioningSessions: ['wago', 'commissioning-sessions'] as const,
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

export function useClaimControllerMutation() {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: ({ id, input }: { id: number; input: ClaimControllerInput }) => claimController(id, input),
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: queryKeys.controllers });
    },
  });
}

export function useCommissioningAttemptMutation(
  attempt: typeof deliverCommissioningSession,
  intent: 'installation' | 'recovery',
) {
  const queryClient = useQueryClient();

  return useMutation({
    gcTime: 0,
    retry: false,
    networkMode: 'always',
    mutationFn: (
      variables: Omit<Parameters<typeof deliverCommissioningSession>[1], 'confirmInstall'> & {
        id: number;
        confirmInstall: boolean;
      },
    ) => {
      const temporarySsh = { ...variables.temporarySsh };
      const confirmInstall = variables.confirmInstall;
      // React Query retains mutation variables, including after reset/unmount.
      // Scrub credentials and approval before starting the request.
      variables.temporarySsh.password = '';
      variables.temporarySsh.username = '';
      variables.confirmInstall = false;
      if (confirmInstall !== true) throw new Error(`Explicit ${intent} consent is required`);
      return attempt(variables.id, { confirmInstall, temporarySsh });
    },
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: queryKeys.controllers });
      await queryClient.invalidateQueries({ queryKey: queryKeys.commissioningSessions });
    },
  });
}

export function useCommissioningSessionsQuery() {
  useWagoLiveQuery(queryKeys.commissioningSessions, 'commissioning-sessions');
  return useQuery({
    queryKey: queryKeys.commissioningSessions,
    queryFn: ({ signal }) => listCommissioningSessions(100, 0, signal),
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

export function useConfirmCommissioningHostKeyMutation() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({
      id,
      hostKeyFingerprint,
      physicalIdentityConfirmed,
    }: {
      id: number;
      hostKeyFingerprint: string;
      physicalIdentityConfirmed?: boolean;
    }) => confirmCommissioningHostKey(id, hostKeyFingerprint, physicalIdentityConfirmed),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: queryKeys.commissioningSessions }),
  });
}

export function useControllersQuery() {
  useWagoLiveQuery(queryKeys.controllers, 'controllers');
  return useQuery({
    queryKey: queryKeys.controllers,
    queryFn: listControllers,
  });
}

export function useCreateCommissioningSessionMutation() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (input: CreateCommissioningSessionInput) => createCommissioningSession(input),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: queryKeys.commissioningSessions }),
  });
}

export function useDeliverCommissioningSessionMutation() {
  return useCommissioningAttemptMutation(deliverCommissioningSession, 'installation');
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

export function useRecoverCommissioningSessionMutation() {
  return useCommissioningAttemptMutation(recoverCommissioningSession, 'recovery');
}

export function useRestartEnrollmentMutation() {
  return useCommissioningAttemptMutation(restartCommissioningEnrollment, 'installation');
}

export function useRemoveCommissioningSessionMutation() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: removeCommissioningSession,
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: queryKeys.controllers });
      await queryClient.invalidateQueries({ queryKey: queryKeys.commissioningSessions });
    },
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
      await queryClient.invalidateQueries({ queryKey: queryKeys.commissioningSessions });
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

export function useRevokeCommissioningSessionMutation() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: revokeCommissioningSession,
    onSuccess: () => queryClient.invalidateQueries({ queryKey: queryKeys.commissioningSessions }),
  });
}
