import { useQueryClient } from '@tanstack/react-query';
import { useCallback, useEffect, useRef, useState } from 'react';
import { useShellyTranslations } from '../i18n';
import { zigbeeApi, type JoinedDevice } from './api';
import { SwitchError, switchToZigbee, type SwitchResult, type SwitchStep } from './switchRun';

/** The running "Switch to Zigbee" of the SwitchView. Leaving the page cancels it; pairing closes by itself. */
export function useSwitchRun(hardwareId: string) {
  const { t } = useShellyTranslations();
  const queryClient = useQueryClient();
  const [step, setStep] = useState<SwitchStep | null>(null);
  const [candidates, setCandidates] = useState<JoinedDevice[]>([]);
  const [result, setResult] = useState<SwitchResult | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [leaving, setLeaving] = useState(false);
  const chosen = useRef<string | null>(null);
  const cancelled = useRef(false);

  useEffect(() => {
    cancelled.current = false;
    return () => {
      cancelled.current = true;
    };
  }, []);

  const start = useCallback(
    (bridgeId: number) => {
      setError(null);
      setCandidates([]);
      chosen.current = null;
      setStep('pairing');
      switchToZigbee({
        api: zigbeeApi,
        hardwareId,
        bridgeId,
        onStep: setStep,
        onCandidates: setCandidates,
        chosen: () => chosen.current,
        cancelled: () => cancelled.current,
        wait: (ms) => new Promise((resolve) => setTimeout(resolve, ms)),
      })
        .then((done) => setResult(done))
        .catch((failure: Error) =>
          setError(failure instanceof SwitchError ? t(`zigbee.errors.${failure.code}`) : failure.message),
        )
        .finally(() => {
          setStep(null);
          // The section shows where the Shelly stands now.
          void queryClient.invalidateQueries({ queryKey: ['shelly', 'zigbee', hardwareId] });
        });
    },
    [hardwareId, queryClient, t],
  );

  /** Zigbee off again before anything was linked. */
  const leave = useCallback(
    async (address: string) => {
      setLeaving(true);
      try {
        await zigbeeApi.disable(hardwareId);
        await zigbeeApi.remove('zigbee2mqtt', address).catch(() => undefined);
        setError(null);
      } catch (failure) {
        setError((failure as Error).message);
      } finally {
        setLeaving(false);
      }
    },
    [hardwareId],
  );

  return {
    step,
    candidates,
    result,
    error,
    leaving,
    start,
    leave,
    choose: (deviceId: string) => {
      chosen.current = deviceId;
    },
  };
}
