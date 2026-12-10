import type { WagoResourceConnection } from '../../diagnostics-types';
import type { WagoController } from '../controllers/entity';
import { staleAfterMs } from '../controllers/presence';
import type { WagoService } from '../controllers/service';
import { freshness } from './store';

type ObservedController = Pick<WagoController, 'id' | 'trustState' | 'capabilities' | 'lastHeartbeatAt'>;

/**
 * A controller's connection as the server currently knows it. Shared by the controller diagnostics
 * and the resource diagnostics, so both pages always agree.
 */
export function observeConnection(controller: ObservedController, wago: WagoService) {
  const runtime = wago.diagnostics.read(controller.id);
  const runtimeGate = wago.runtimeGate?.(controller.id) ?? null;
  const heartbeatAt = runtime.heartbeatAt ?? controller.lastHeartbeatAt;
  const staleAfter = staleAfterMs(controller.capabilities);
  const heartbeatFreshness = freshness(heartbeatAt, Date.now(), staleAfter);
  const stateFreshness = freshness(runtime.stateSourceAt, Date.now(), staleAfter);
  const lost = runtime.connected === false || wago.diagnostics.connectionLost(controller.id);
  const connected = !lost && (heartbeatFreshness === 'fresh' || stateFreshness === 'fresh');
  const connectivity =
    controller.trustState !== 'claimed'
      ? 'untrusted'
      : (runtimeGate ?? (lost ? 'disconnected' : connected ? 'online' : 'stale'));
  return { runtime, runtimeGate, heartbeatAt, heartbeatFreshness, stateFreshness, connected, connectivity };
}

/**
 * The same observation reduced to online/offline. A controller that is not enrolled or whose runtime is
 * being replaced is unknown. `since` is the last heartbeat of an offline controller, if one is known.
 */
export function resourceConnection(controller: ObservedController, wago: WagoService): WagoResourceConnection {
  const { connectivity, heartbeatAt, connected } = observeConnection(controller, wago);
  if (connectivity === 'online') return { status: 'online', since: null };
  if (connectivity === 'stale' || connectivity === 'disconnected')
    return { status: 'offline', since: heartbeatAt ?? null };
  // The server has not confirmed the controller's runtime yet, as after a restart until its first heartbeat. Commands
  // wait for that, but whether the controller is reachable is already known: one that is down stays reported as such.
  if (connectivity === 'runtime_check') {
    return connected ? { status: 'online', since: null } : { status: 'offline', since: heartbeatAt ?? null };
  }
  return { status: 'unknown', since: null };
}
