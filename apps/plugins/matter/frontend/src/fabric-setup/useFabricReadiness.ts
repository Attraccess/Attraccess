import { useQueryClient } from '@tanstack/react-query';
import { useCallback, useEffect, useMemo, useRef } from 'react';
import type { ConnectionStatus } from '../api';
import type { FabricStatus, StorageState } from '../fabric/api';
import { FABRIC_POLL_MS, STALE_REQUEST_MS, fabricStatusQuery } from '../fabric/fabricStatusQuery';
import type { MatterPermissions } from '../permissions';
import { queryKeys } from '../queryKeys';
import { useMatterQuery } from '../useMatterQuery';
import { getCommissioningReadiness } from './api';
import { readinessOfAnswer, readinessOfFabric, storageOfAnswer, type FabricReadiness } from './fabricReadiness';

export { STALE_REQUEST_MS };

export interface FabricReadinessValue {
  readiness: FabricReadiness;
  /** The storage state with the last answer, or null before one: why the fabric is `unreachable`. */
  storage: StorageState | null;
  /** The last readiness request failed and no earlier answer is known (the readiness is then `unknown`). */
  loadFailed: boolean;
  /**
   * Adopts a fabric status the page already holds: the one creating the fabric returned, or the one the
   * Infrastructure fabric section loaded while this hook does not poll.
   */
  adopt: (status: FabricStatus) => void;
  /** Asks again now, e.g. after the setup dialog closed. */
  refresh: () => Promise<void>;
}

type Source = 'readiness' | 'fabric' | null;

/** Users who may commission ask the readiness endpoint; readers without that key derive it from the fabric status. */
function sourceOf({ known, canCommission, canRead }: MatterPermissions): Source {
  if (!known) return null;
  if (canCommission) return 'readiness';
  return canRead ? 'fabric' : null;
}

/**
 * The one fabric readiness of the Matter page (ATT-1464), read by FabricSetupProvider for the banner, the
 * Commissioning gate and the Infrastructure fabric card. It loads on mount, again when the sidecar connection state
 * changes or polling resumes, and polls every FABRIC_POLL_MS while the browser tab is visible and `polling` is on (off
 * on Infrastructure, whose fabric section polls the fabric status query and passes each status to `adopt`). Readers
 * without commission permission read the fabric status query itself, so the fabric section, the Health tab and this
 * hook share one request. A read that runs for STALE_REQUEST_MS counts as failed. Nothing is requested that the permissions would
 * get a 403 for.
 *
 * Before the first answer the readiness is `unknown`, so no setup prompt flashes. A failed request keeps the last
 * known answer: a passing network error must not swap a running commissioning flow for the gate.
 */
export function useFabricReadiness(
  permissions: MatterPermissions,
  connection: ConnectionStatus | null,
  polling = true,
): FabricReadinessValue {
  const source = sourceOf(permissions);
  const queryClient = useQueryClient();
  const connectionState = connection?.state ?? null;
  const pollMs = polling ? FABRIC_POLL_MS : false;
  const answer = useMatterQuery({
    queryKey: queryKeys.readiness(),
    queryFn: (signal) => getCommissioningReadiness(signal),
    enabled: source === 'readiness' && polling,
    pollMs,
    timeoutMs: STALE_REQUEST_MS,
  });
  const fabric = useMatterQuery({
    ...fabricStatusQuery,
    enabled: source === 'fabric' && polling,
    pollMs,
  });

  // The sidecar connection changed: what the fabric is may have changed with it, so a read still running from before is
  // replaced. The first answer of the connection status is no change (the readiness is read on mount), so it does not
  // send a second request.
  const seenState = useRef(connectionState);
  useEffect(() => {
    const previous = seenState.current;
    seenState.current = connectionState;
    if (previous === null || previous === connectionState || source === null) return;
    const queryKey = source === 'readiness' ? queryKeys.readiness() : queryKeys.fabric();
    void queryClient.invalidateQueries({ queryKey, exact: true }, { cancelRefetch: true });
  }, [connectionState, source, queryClient]);

  const { refetch: refetchAnswer } = answer;
  const { refetch: refetchFabric } = fabric;
  const refresh = useCallback(async () => {
    if (source === 'readiness') await refetchAnswer();
    else if (source === 'fabric') await refetchFabric();
  }, [source, refetchAnswer, refetchFabric]);

  const adopt = useCallback(
    (status: FabricStatus) => {
      // A read that started before must not bring the old state back. The fabric section passes what the fabric query
      // already holds (also its cached status on mount, while its fresh read runs): that read is kept.
      if (status !== queryClient.getQueryData(queryKeys.fabric())) {
        void queryClient.cancelQueries({ queryKey: queryKeys.fabric(), exact: true });
        queryClient.setQueryData(queryKeys.fabric(), status);
      }
      void queryClient.cancelQueries({ queryKey: queryKeys.readiness(), exact: true });
      queryClient.setQueryData(queryKeys.readiness(), { state: readinessOfFabric(status), storage: status.storage });
    },
    [queryClient],
  );

  let readiness: FabricReadiness = 'unknown';
  if (source === 'readiness') readiness = readinessOfAnswer(answer.data);
  else if (source === 'fabric') {
    // The page's connection status is newer than the last fabric answer.
    readiness = connectionState && connectionState !== 'connected' ? 'not_connected' : readinessOfFabric(fabric.data);
  }
  const storage = source === 'fabric' ? (fabric.data?.storage ?? null) : storageOfAnswer(answer.data);
  const active = source === 'readiness' ? answer : fabric;
  const loadFailed = active.error !== null && readiness === 'unknown';
  return useMemo(
    () => ({ readiness, storage, loadFailed, adopt, refresh }),
    [readiness, storage, loadFailed, adopt, refresh],
  );
}
