import type { WagoController } from '../controllers/entity';
import { staleAfterMs } from '../controllers/presence';
import type { WagoService } from '../controllers/service';
import { freshness } from './store';

type ObservedController = Pick<WagoController, 'id' | 'trustState' | 'capabilities' | 'lastHeartbeatAt'>;

/** A controller's connection as the server currently knows it. */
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
