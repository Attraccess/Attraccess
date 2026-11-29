/** `docker stop` allows ten seconds before it kills the process. */
export const SHUTDOWN_POLICY_TIMEOUT_MS = 5000;

/**
 * Stopping the process takes the link down, so the disconnect policies apply before the client ends. They persist the
 * outage start, which keeps a watchdog deadline across the restart; ending the client first would exit before that.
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
