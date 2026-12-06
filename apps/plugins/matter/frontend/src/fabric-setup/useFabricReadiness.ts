import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { ConnectionStatus } from '../api';
import { getFabricStatus, type FabricStatus, type StorageState } from '../fabric/api';
import { FABRIC_POLL_MS } from '../fabric/useFabricStatus';
import type { MatterPermissions } from '../permissions';
import { useVisiblePoll } from '../useVisiblePoll';
import { getCommissioningReadiness } from './api';
import { readinessOfAnswer, readinessOfFabric, storageOfAnswer, type FabricReadiness } from './fabricReadiness';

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

/** A request still running after this long no longer holds back the next poll, so a stalled one cannot stop polling. */
export const STALE_REQUEST_MS = 3 * FABRIC_POLL_MS;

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
 * on Infrastructure, whose fabric section polls the same status and passes it to `adopt`). A poll is skipped while the
 * previous one is still running, unless it has been running for STALE_REQUEST_MS. Nothing is requested that the
 * permissions would get a 403 for.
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
  const [answer, setAnswer] = useState<FabricReadiness>('unknown');
  const [answerStorage, setAnswerStorage] = useState<StorageState | null>(null);
  const [fabric, setFabric] = useState<FabricStatus | null>(null);
  const [failed, setFailed] = useState(false);
  const seq = useRef(0);
  /** Start time of the running request, or null. */
  const pending = useRef<number | null>(null);
  const connectionState = connection?.state ?? null;

  const refresh = useCallback(async () => {
    if (source === null) return;
    const mine = ++seq.current;
    pending.current = Date.now();
    try {
      if (source === 'readiness') {
        const raw = await getCommissioningReadiness();
        if (mine === seq.current) {
          setAnswer(readinessOfAnswer(raw));
          setAnswerStorage(storageOfAnswer(raw));
        }
      } else {
        const next = await getFabricStatus();
        if (mine === seq.current) setFabric(next ?? null);
      }
      if (mine === seq.current) setFailed(false);
    } catch {
      if (mine === seq.current) setFailed(true);
    } finally {
      if (mine === seq.current) pending.current = null;
    }
  }, [source]);

  const poll = useCallback(() => {
    const started = pending.current;
    if (started === null || Date.now() - started >= STALE_REQUEST_MS) void refresh();
  }, [refresh]);

  useEffect(() => {
    if (polling) void refresh();
  }, [refresh, polling, connectionState]);
  useVisiblePoll(poll, FABRIC_POLL_MS, polling && source !== null);

  const adopt = useCallback((status: FabricStatus) => {
    // A poll that started before must not bring the old state back.
    seq.current += 1;
    pending.current = null;
    setFabric(status);
    setAnswer(readinessOfFabric(status));
    setAnswerStorage(status.storage);
    setFailed(false);
  }, []);

  let readiness: FabricReadiness = 'unknown';
  if (source === 'readiness') readiness = answer;
  else if (source === 'fabric') {
    // The page's connection status is newer than the last fabric answer.
    readiness = connectionState && connectionState !== 'connected' ? 'not_connected' : readinessOfFabric(fabric);
  }
  const storage = source === 'fabric' ? (fabric?.storage ?? null) : answerStorage;
  const loadFailed = failed && readiness === 'unknown';
  return useMemo(
    () => ({ readiness, storage, loadFailed, adopt, refresh }),
    [readiness, storage, loadFailed, adopt, refresh],
  );
}
