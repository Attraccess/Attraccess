import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { ConnectionStatus } from '../api';
import { getFabricStatus, type FabricBackupStatus } from '../fabric-backup/api';
import { FABRIC_POLL_MS } from '../fabric-backup/useFabricBackup';
import type { MatterPermissions } from '../permissions';
import { useVisiblePoll } from '../useVisiblePoll';
import { getCommissioningReadiness } from './api';
import { readinessOfAnswer, readinessOfFabric, type FabricReadiness } from './fabricReadiness';

export interface FabricReadinessValue {
  readiness: FabricReadiness;
  /** The last readiness request failed (the readiness is then `unknown`). */
  loadFailed: boolean;
  /** Adopts the status a fabric action (create, restore, key acknowledgement) returned, at once. */
  adopt: (status: FabricBackupStatus) => void;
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
 * Commissioning gate and the Infrastructure fabric card. It loads on mount and polls every FABRIC_POLL_MS while the
 * browser tab is visible; nothing is requested that the permissions would get a 403 for. A failed request makes the
 * readiness `unknown`, so no setup prompt flashes on a stale answer.
 */
export function useFabricReadiness(
  permissions: MatterPermissions,
  connection: ConnectionStatus | null,
): FabricReadinessValue {
  const source = sourceOf(permissions);
  const [answer, setAnswer] = useState<FabricReadiness>('unknown');
  const [fabric, setFabric] = useState<FabricBackupStatus | null>(null);
  const [failed, setFailed] = useState(false);
  const seq = useRef(0);

  const refresh = useCallback(async () => {
    if (source === null) return;
    const mine = ++seq.current;
    try {
      if (source === 'readiness') {
        const next = readinessOfAnswer(await getCommissioningReadiness());
        if (mine === seq.current) setAnswer(next);
      } else {
        const next = await getFabricStatus();
        if (mine === seq.current) setFabric(next ?? null);
      }
      if (mine === seq.current) setFailed(false);
    } catch {
      if (mine !== seq.current) return;
      setAnswer('unknown');
      setFabric(null);
      setFailed(true);
    }
  }, [source]);

  useEffect(() => {
    void refresh();
  }, [refresh]);
  useVisiblePoll(refresh, FABRIC_POLL_MS, source !== null);

  const adopt = useCallback((status: FabricBackupStatus) => {
    // A poll that started before the action must not bring the old state back.
    seq.current += 1;
    setFabric(status);
    // The action just reached the sidecar, so it is connected.
    setAnswer(readinessOfFabric(status, true));
    setFailed(false);
  }, []);

  let readiness: FabricReadiness = 'unknown';
  if (source === 'readiness') readiness = answer;
  else if (source === 'fabric')
    readiness = readinessOfFabric(fabric, connection ? connection.state === 'connected' : null);
  const loadFailed = failed && readiness === 'unknown';
  return useMemo(() => ({ readiness, loadFailed, adopt }), [readiness, loadFailed, adopt]);
}
