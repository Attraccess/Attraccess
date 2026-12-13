import type { DeviceHealth } from '@attraccess/plugins-backend-sdk';
import type { WagoService } from '../controllers/service';
import type { ControllerConnection } from './live/model';
import type { WagoLiveState } from './live/live-state.service';

const BY_CONNECTION: Record<ControllerConnection, Pick<DeviceHealth, 'state' | 'reason'>> = {
  current: { state: 'reachable', reason: null },
  unheard: { state: 'unknown', reason: 'not_reported' },
  offline: { state: 'unreachable', reason: 'device_unreachable' },
  stale: { state: 'stale', reason: 'stale' },
  untracked: { state: 'faulted', reason: 'too_many_restarts' },
  hardware_unavailable: { state: 'faulted', reason: 'hardware_unavailable' },
  // Every publication passes through here; `unknown` never starts a flow.
  configuration_pending: { state: 'unknown', reason: 'configuration_pending' },
};

/** Values and events of a controller count only while this says `reachable`. */
export function controllerHealth(controllerId: number, live: WagoLiveState, wago: WagoService): DeviceHealth {
  const connection = live.connection(controllerId);
  const since = connection === 'offline' || connection === 'stale' ? live.heardAt(controllerId) : null;
  // A controller that is gone stays reported as gone, even while its runtime is not confirmed.
  const gate = since === null ? wago.runtimeGate(controllerId) : null;
  return gate ? { state: 'unknown', reason: gate, since: null } : { ...BY_CONNECTION[connection], since };
}
