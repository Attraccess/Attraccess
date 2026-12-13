// The `matter` object each node puts into the payload: the contract flows are built on, and the one other device
// plugins follow under their own key.
import type { NodeHealth } from '@attraccess/matter-contract';
import type { HealthState } from '../../shared/devices';
import type { Observation, Value } from './condition';
import type { DeviceModel } from './device-model';
import type { Reading } from './reading';
import type { Target } from './state-config';

/** The state changed, read and wait nodes. */
export type StateOutput = Reading & { capability: string; nodeId: string; endpointId: number; deviceName: string };

export type StateChangedOutput = StateOutput & { previousValue: Value | null; observation: Observation };

export type WaitOutcome = 'matched' | 'timeout' | 'detached';
export type WaitOutput = StateOutput & { outcome: WaitOutcome };

export type EventOutput = {
  eventId: string;
  event: string;
  nodeId: string;
  endpointId: number;
  deviceName: string;
  observedAt: string;
  observation: 'live' | 'recovered';
  data: Record<string, string | number | null>;
};

export type HealthOutput = {
  nodeId: string;
  deviceName: string;
  state: HealthState;
  previousState: HealthState;
  reason: NodeHealth['reason'];
  fault: NodeHealth['fault'];
  since: string;
  lastContactAt: string | null;
};

/** `model` is null while nobody can say what the device is called. */
export const stateOutput = (
  { ref, nodeId, endpointId }: Pick<Target, 'ref' | 'nodeId' | 'endpointId'>,
  reading: Reading,
  model: DeviceModel | null,
): StateOutput => ({
  ...reading,
  capability: ref,
  nodeId,
  endpointId,
  deviceName: model?.nameOf(endpointId) ?? `Matter ${nodeId}`,
});
