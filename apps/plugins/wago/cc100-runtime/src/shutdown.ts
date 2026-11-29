import { existsSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { type MqttClient } from 'mqtt';

/** `docker stop` allows ten seconds before it kills the process. */
export const SHUTDOWN_POLICY_TIMEOUT_MS = 5000;

/** How long a credential handoff waits for the broker to acknowledge outstanding messages before it drops them. */
export const SESSION_END_TIMEOUT_MS = 3000;

/** The removal script creates this file in the state directory before it stops the runtime. */
export const DECOMMISSION_MARKER = 'decommission';

/**
 * What a stopping process does with its outputs. A removed controller has no server to take over, so every output
 * switches off; any other stop (an update, a restart) applies the disconnect policies.
 */
export function shutdownPolicy<T>(statePath: string, policies: { disconnect: T; decommission: T }): T {
  return existsSync(join(dirname(statePath), DECOMMISSION_MARKER)) ? policies.decommission : policies.disconnect;
}

/**
 * Stopping the process takes the link down, so the output policy applies before the client ends. The disconnect
 * policies persist the outage start, which keeps a watchdog deadline across the restart; ending the client first would
 * exit before that.
 */
export async function shutdownRuntime(
  disconnect: (() => Promise<void>) | undefined,
  end: (() => Promise<void>) | undefined,
  onError: (error: unknown) => void,
  timeoutMs = SHUTDOWN_POLICY_TIMEOUT_MS,
): Promise<void> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const deadline = new Promise<void>((resolve) => (timer = setTimeout(resolve, timeoutMs)));
  await Promise.race([Promise.resolve(disconnect?.()).catch(onError), deadline]);
  clearTimeout(timer);
  await end?.();
}

/**
 * Ends the MQTT session with a DISCONNECT, which discards its last will. mqtt.js first waits for every unacknowledged
 * QoS 1 message and never calls back when the socket dies meanwhile; `end(true)` does nothing once that wait began.
 * After `timeoutMs` the wait is abandoned: the outstanding messages fail and the socket closes without a DISCONNECT.
 * Without a connection the session is closed at once, since mqtt.js would send a queued DISCONNECT on the next one.
 */
export async function endSession(
  client: Pick<
    MqttClient,
    'connected' | 'disconnecting' | 'end' | 'outgoing' | 'removeAllListeners' | 'removeOutgoingMessage'
  >,
  timeoutMs = SESSION_END_TIMEOUT_MS,
): Promise<void> {
  const forceEnd = () => new Promise<void>((resolve) => client.end(true, () => resolve()));
  if (!client.connected) return forceEnd();
  let timer: ReturnType<typeof setTimeout> | undefined;
  const late = Symbol('late');
  const outcome = await Promise.race([
    new Promise<void>((resolve) => client.end(false, () => resolve())),
    new Promise((resolve) => (timer = setTimeout(resolve, timeoutMs, late))),
  ]);
  clearTimeout(timer);
  if (outcome !== late) return;
  client.removeAllListeners('outgoingEmpty');
  client.disconnecting = false;
  for (const id of Object.keys(client.outgoing)) client.removeOutgoingMessage(Number(id));
  await forceEnd();
}
