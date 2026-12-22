/** What an API instance knows about its shared connection to one MQTT server. */
export type MqttConnectionStateName = 'connected' | 'connecting' | 'error' | 'not_in_use';

export interface MqttConnectionState {
  state: MqttConnectionStateName;
  /** ISO time the state has held since; null for `not_in_use`. */
  since: string | null;
  /** The last error of an attempt, cleared by a connect; null when none is known. */
  lastError: string | null;
}

export const NOT_IN_USE: MqttConnectionState = { state: 'not_in_use', since: null, lastError: null };

/** Worst state wins: an error on any instance is shown. */
const SEVERITY: Record<MqttConnectionStateName, number> = { error: 3, connecting: 2, connected: 1, not_in_use: 0 };

/** The state of a server over several instances: the worst one, with the message of an instance that reports it. */
export function mergeConnectionStates(states: readonly MqttConnectionState[]): MqttConnectionState {
  let worst: MqttConnectionState = NOT_IN_USE;
  for (const candidate of states) {
    if (SEVERITY[candidate.state] > SEVERITY[worst.state]) worst = candidate;
  }
  return { ...worst };
}
