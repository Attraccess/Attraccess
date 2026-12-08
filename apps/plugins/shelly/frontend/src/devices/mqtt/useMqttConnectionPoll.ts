import { useCallback, useEffect, useRef, useState } from 'react';
import { getMqttState, type ShellyMqttState } from '../../api';

// A Shelly restarts in a few seconds and then connects; past a minute something is wrong (address, credentials, TLS).
export const MQTT_POLL_INTERVAL_MS = 3000;
export const MQTT_POLL_TIMEOUT_MS = 60_000;

/** `waiting` while polling, then `connected`, or `timeout` when the device did not connect in time. */
export type MqttPollPhase = 'idle' | 'waiting' | 'connected' | 'timeout';

/**
 * After a save: asks the device every few seconds whether it is connected to the broker, until it is or the time is
 * up. Failed reads are expected while the device restarts and are ignored. Every fresh state goes to `onState`.
 */
export function useMqttConnectionPoll(deviceId: number | null, onState: (state: ShellyMqttState) => void) {
  const [phase, setPhase] = useState<MqttPollPhase>('idle');
  // Restarting the poll (re-check) needs a new effect run even when the phase is already `waiting`.
  const [run, setRun] = useState(0);
  const onStateRef = useRef(onState);
  useEffect(() => {
    onStateRef.current = onState;
  });

  useEffect(() => {
    if (phase !== 'waiting' || deviceId === null) return;
    let cancelled = false;
    let timer: ReturnType<typeof setTimeout>;
    const deadline = Date.now() + MQTT_POLL_TIMEOUT_MS;
    const tick = async () => {
      try {
        const state = await getMqttState(deviceId);
        if (cancelled) return;
        onStateRef.current(state);
        if (state.connected) {
          setPhase('connected');
          return;
        }
      } catch {
        // The device is restarting.
      }
      if (cancelled) return;
      if (Date.now() >= deadline) setPhase('timeout');
      else timer = setTimeout(() => void tick(), MQTT_POLL_INTERVAL_MS);
    };
    timer = setTimeout(() => void tick(), MQTT_POLL_INTERVAL_MS);
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [phase, deviceId, run]);

  const start = useCallback(() => {
    setPhase('waiting');
    setRun((value) => value + 1);
  }, []);
  const reset = useCallback(() => setPhase('idle'), []);

  return { phase, start, reset };
}
