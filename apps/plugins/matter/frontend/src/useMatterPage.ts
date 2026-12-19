import { useQueryClient } from '@tanstack/react-query';
import { useCallback, useMemo } from 'react';
import type { MatterConnectionValue } from './MatterConnectionContext';
import type { MatterPermissions } from './permissions';
import { queryKeys } from './queryKeys';
import { useMatterQuery } from './useMatterQuery';
import { withTimeout } from './withTimeout';
import {
  getSettings,
  getStatus,
  reconnect,
  removeSettings,
  saveSettings,
  type ConnectionSettings,
  type ConnectionStatus,
  type SettingsInput,
} from './api';

/** How often the open page refreshes the connection status. */
export const STATUS_POLL_MS = 5_000;

/** A request still pending after this long counts as failed, so one hung request cannot stop the polling. */
export const REQUEST_TIMEOUT_MS = 2 * STATUS_POLL_MS;

/**
 * Polls the connection status while the page is open (`canRead`), and the settings while the Infrastructure tab, which
 * edits them, is open (`settingsActive`, `canManage`): a change another administrator saved reaches the open form (see
 * SettingsForm), and a first load that failed (API briefly down) is retried without a manual reload. Saving and
 * removing refresh both. Both polls pause while the browser tab is hidden and load once when it is visible again.
 *
 * Both are queries of the shared cache, which never starts a second request while one is running, and a hanging request
 * fails after REQUEST_TIMEOUT_MS so it cannot stop the polling. A result the page writes itself (save, "Retry now")
 * cancels the reads that are running first, so a late poll answer never overwrites a newer one.
 *
 * Nothing is requested that the API would refuse: the status needs `canRead`, the settings need `canManage`. Until the
 * host has pushed the auth state (`known`), nothing is requested and the page keeps loading.
 */
export function useMatterPage(
  { known, canRead, canManage }: MatterPermissions,
  settingsActive: boolean,
): MatterConnectionValue {
  const queryClient = useQueryClient();
  const status = useMatterQuery<ConnectionStatus>({
    queryKey: queryKeys.connectionStatus(),
    queryFn: (signal) => getStatus(signal),
    enabled: known && canRead,
    pollMs: STATUS_POLL_MS,
    timeoutMs: REQUEST_TIMEOUT_MS,
  });
  const settings = useMatterQuery<ConnectionSettings>({
    queryKey: queryKeys.connectionSettings(),
    queryFn: (signal) => getSettings(signal),
    enabled: known && canManage && settingsActive,
    pollMs: STATUS_POLL_MS,
    timeoutMs: REQUEST_TIMEOUT_MS,
  });
  const { refetch: refetchStatus } = status;
  const { refetch: refetchSettings } = settings;

  /** Reads again from scratch: the reads that run now are cancelled, not waited for. */
  const refresh = useCallback(
    async (refetch: () => Promise<unknown>, queryKey: readonly unknown[]) => {
      await queryClient.cancelQueries({ queryKey, exact: true });
      await refetch();
    },
    [queryClient],
  );

  const save = useCallback(
    async (input: SettingsInput) => {
      const saved = await saveSettings(input);
      // A poll that started before the save must not bring the old settings back.
      await queryClient.cancelQueries({ queryKey: queryKeys.connectionSettings(), exact: true });
      queryClient.setQueryData(queryKeys.connectionSettings(), saved);
      await refresh(refetchStatus, queryKeys.connectionStatus());
      return saved;
    },
    [queryClient, refresh, refetchStatus],
  );

  const remove = useCallback(async () => {
    await removeSettings();
    await Promise.all([
      refresh(refetchSettings, queryKeys.connectionSettings()),
      refresh(refetchStatus, queryKeys.connectionStatus()),
    ]);
  }, [refresh, refetchSettings, refetchStatus]);

  /** "Retry now": reconnects at once and shows the status right after. Needs `canManage`. */
  const retryNow = useCallback(async () => {
    const next = await withTimeout(() => reconnect(), REQUEST_TIMEOUT_MS);
    await queryClient.cancelQueries({ queryKey: queryKeys.connectionStatus(), exact: true });
    queryClient.setQueryData(queryKeys.connectionStatus(), next);
  }, [queryClient]);

  // The settings are loading while the tab that shows them waits for their first answer.
  const settingsLoading = canManage && settingsActive && settings.data === null && settings.error === null;
  const loading = !known || (canRead && status.loading) || settingsLoading;
  return useMemo(
    () => ({
      settings: settings.data,
      settingsError: settings.error,
      status: status.data,
      statusError: status.error,
      loading,
      save,
      remove,
      retryNow,
    }),
    [settings.data, settings.error, status.data, status.error, loading, save, remove, retryNow],
  );
}
