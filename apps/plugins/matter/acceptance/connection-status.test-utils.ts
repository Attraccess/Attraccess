import type { ConnectionStatus, SidecarConnection } from '../backend/client/connection';
import { Signal } from './signal.test-utils';

/** Resolves once the connection's status matches, checked now and on every change of state or reason. */
export function connectionStatus(
  connection: SidecarConnection,
  waitingFor: string,
  matches: (status: ConnectionStatus) => boolean,
  timeoutMs?: number,
): Promise<void> {
  const changed = new Signal();
  const unsubscribe = connection.onStateChange(() => changed.notify());
  return changed
    .until(
      waitingFor,
      () => matches(connection.status()),
      () => connection.status(),
      timeoutMs,
    )
    .finally(unsubscribe);
}
