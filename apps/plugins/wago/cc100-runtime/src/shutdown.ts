import { existsSync } from 'node:fs';
import { dirname, join } from 'node:path';

/** `docker stop` allows ten seconds before it kills the process. */
export const SHUTDOWN_POLICY_TIMEOUT_MS = 5000;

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
