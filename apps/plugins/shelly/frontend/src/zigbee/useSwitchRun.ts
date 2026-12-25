import { useQueryClient } from '@tanstack/react-query';
import { useCallback, useEffect, useRef, useState } from 'react';
import { zigbeeApi, type JoinedDevice, type ZigbeeState } from './api';
import { leaveZigbee, SwitchError, switchToZigbee, type SwitchResult, type SwitchStep } from './switchRun';

/** The running "Switch to Zigbee", held by the ZigbeeSection and shown by its SwitchView. */
export interface SwitchRun {
  step: SwitchStep | null;
  candidates: JoinedDevice[];
  /** Seconds the network stays open, while waiting for the Shelly to join. */
  remaining: number | null;
  result: SwitchResult | null;
  error: Error | null;
  leaving: boolean;
  stopping: boolean;
  /** Devices that joined and are still in Zigbee2MQTT after "Back to Wi-Fi": one of them may be the Shelly. */
  leftovers: JoinedDevice[];
  /** The device of the Shelly when Zigbee2MQTT kept it after "Back to Wi-Fi". */
  stillListed: string | null;
  /** The device the person said is the Shelly. */
  chosen: string | null;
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
 * the section or "Stop" cancels it. `reachable` is whether the Shelly answers over Wi-Fi now; `onChanged` tells the
 * device page that the link or the flows changed.
 */
export function useSwitchRun(hardwareId: string, reachable: boolean | undefined, onChanged: () => void): SwitchRun {
  const queryClient = useQueryClient();
  const [step, setStep] = useState<SwitchStep | null>(null);
  const [candidates, setCandidates] = useState<JoinedDevice[]>([]);
  const [remaining, setRemaining] = useState<number | null>(null);
  const [result, setResult] = useState<SwitchResult | null>(null);
  // `unanswered`: a request failed while the Shelly did not answer, which is over once it answers again.
  const [failure, setFailure] = useState<{ error: Error; unanswered: boolean } | null>(null);
  const [leaving, setLeaving] = useState(false);
  const [stopping, setStopping] = useState(false);
  const [leftovers, setLeftovers] = useState<JoinedDevice[]>([]);
  const [stillListed, setStillListed] = useState<string | null>(null);
  const [picked, setPicked] = useState<string | null>(null);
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

  // After `refresh`, so that it is known whether the Shelly answered when this failed.
  const fail = useCallback(
    (error: Error) => {
      const state = queryClient.getQueryData<ZigbeeState>(['shelly', 'zigbee', hardwareId]);
      // What the switch found out itself stays the explanation of where it stopped.
      const own = error instanceof SwitchError && error.code !== 'unreachable';
      setFailure({ error, unanswered: !own && state?.reachable === false });
    },
    [hardwareId, queryClient],
  );

  useEffect(() => {
    if (reachable) setFailure((current) => (current?.unanswered ? null : current));
  }, [reachable]);

  const start = useCallback(
    (bridgeId: number) => {
      let failed: Error | null = null;
      setFailure(null);
      setCandidates([]);
      setRemaining(null);
      setStopping(false);
      setLeftovers([]);
      setStillListed(null);
      setPicked(null);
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
        .catch((error: Error) => {
          // A stopped run fails where it was stopped; that is no news.
          if (!cancelled.current) failed = error;
        })
        // Only then: what was known before the run would be shown for a moment.
        .finally(() =>
          refresh().then(() => {
            if (failed) fail(failed);
            setStep(null);
            onChanged();
          }),
        );
    },
    [fail, hardwareId, onChanged, refresh],
  );

  const leave = useCallback(
    async (address: string) => {
      setLeaving(true);
      try {
        const left = await leaveZigbee(zigbeeApi, hardwareId, address);
        setStillListed(left.stillListed ? address : null);
        setFailure(null);
        setLeftovers([...joined.current.values()].filter((device) => device.deviceId !== address));
        joined.current.clear();
        await refresh();
      } catch (error) {
        await refresh();
        fail(error as Error);
      } finally {
        setLeaving(false);
        onChanged();
      }
    },
    [fail, hardwareId, onChanged, refresh],
  );

  return {
    step,
    candidates,
    remaining,
    result,
    error: failure?.error ?? null,
    leaving,
    stopping,
    leftovers,
    stillListed,
    chosen: picked,
    start,
    stop: () => {
      cancelled.current = true;
      setStopping(true);
    },
    leave,
    choose: (deviceId) => {
      chosen.current = deviceId;
      setPicked(deviceId);
    },
    dismiss: () => setFailure(null),
  };
}
