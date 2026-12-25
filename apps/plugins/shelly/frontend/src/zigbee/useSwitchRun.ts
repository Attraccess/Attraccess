import { useQueryClient } from '@tanstack/react-query';
import { useCallback, useEffect, useRef, useState } from 'react';
import { useShellyTranslations } from '../i18n';
import { zigbeeApi, type JoinedDevice } from './api';
import { SwitchError, switchToZigbee, type SwitchResult, type SwitchStep } from './switchRun';

/** The running "Switch to Zigbee", held by the ZigbeeSection and shown by its SwitchView. */
export interface SwitchRun {
  step: SwitchStep | null;
  candidates: JoinedDevice[];
  /** Seconds the network stays open, while waiting for the Shelly to join. */
  remaining: number | null;
  result: SwitchResult | null;
  error: string | null;
  leaving: boolean;
  stopping: boolean;
  /** Devices that joined and are still in Zigbee2MQTT after "Go back": one of them may be the Shelly. */
  leftovers: JoinedDevice[];
  start(bridgeId: number): void;
  stop(): void;
  /** Zigbee off again before anything was linked. */
  leave(address: string): Promise<void>;
  choose(deviceId: string): void;
  /** Forgets the last outcome. */
  dismiss(): void;
}

/**
 * The state of the ZigbeeSection's switch. It outlives what the section shows while the Shelly restarts; only leaving
 * the section or "Stop" cancels it.
 */
export function useSwitchRun(hardwareId: string): SwitchRun {
  const { t } = useShellyTranslations();
  const queryClient = useQueryClient();
  const [step, setStep] = useState<SwitchStep | null>(null);
  const [candidates, setCandidates] = useState<JoinedDevice[]>([]);
  const [remaining, setRemaining] = useState<number | null>(null);
  const [result, setResult] = useState<SwitchResult | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [leaving, setLeaving] = useState(false);
  const [stopping, setStopping] = useState(false);
  const [leftovers, setLeftovers] = useState<JoinedDevice[]>([]);
  const chosen = useRef<string | null>(null);
  const cancelled = useRef(false);
  const joined = useRef(new Map<string, JoinedDevice>());

  useEffect(() => {
    cancelled.current = false;
    return () => {
      cancelled.current = true;
    };
  }, []);

  // The section shows where the Shelly stands now.
  const refresh = useCallback(
    () => queryClient.invalidateQueries({ queryKey: ['shelly', 'zigbee', hardwareId] }),
    [hardwareId, queryClient],
  );

  const start = useCallback(
    (bridgeId: number) => {
      setError(null);
      setCandidates([]);
      setRemaining(null);
      setStopping(false);
      setLeftovers([]);
      chosen.current = null;
      cancelled.current = false;
      setStep('pairing');
      switchToZigbee({
        api: zigbeeApi,
        hardwareId,
        bridgeId,
        onStep: setStep,
        onCandidates: setCandidates,
        onJoined: (devices) => devices.forEach((device) => joined.current.set(device.deviceId, device)),
        onRemaining: setRemaining,
        chosen: () => chosen.current,
        cancelled: () => cancelled.current,
        wait: (ms) => new Promise((resolve) => setTimeout(resolve, ms)),
      })
        .then((done) => setResult(done))
        .catch((failure: Error) => {
          // A stopped run fails where it was stopped; that is no news.
          if (cancelled.current) return;
          setError(failure instanceof SwitchError ? t(`zigbee.errors.${failure.code}`) : failure.message);
        })
        // Only then: what was known before the run would be shown for a moment.
        .finally(() => refresh().then(() => setStep(null)));
    },
    [hardwareId, refresh, t],
  );

  const leave = useCallback(
    async (address: string) => {
      setLeaving(true);
      try {
        await zigbeeApi.disable(hardwareId);
        await zigbeeApi.remove('zigbee2mqtt', address).catch(() => undefined);
        setError(null);
        setLeftovers([...joined.current.values()].filter((device) => device.deviceId !== address));
        joined.current.clear();
        await refresh();
      } catch (failure) {
        setError((failure as Error).message);
      } finally {
        setLeaving(false);
      }
    },
    [hardwareId, refresh],
  );

  return {
    step,
    candidates,
    remaining,
    result,
    error,
    leaving,
    stopping,
    leftovers,
    start,
    stop: () => {
      cancelled.current = true;
      setStopping(true);
    },
    leave,
    choose: (deviceId) => {
      chosen.current = deviceId;
    },
    dismiss: () => setError(null),
  };
}
