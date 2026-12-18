/**
 * Runs a request that is aborted, and fails, when it is still pending after `timeoutMs`. A hung request would block
 * the next poll of its query (a query never starts a second fetch while one runs), so every polled read has one. The
 * request gets the signal to cancel its network call; the race makes a request that ignores the signal fail too.
 */
export function withTimeout<T>(run: (signal: AbortSignal) => Promise<T>, timeoutMs: number): Promise<T> {
  const controller = new AbortController();
  return new Promise<T>((resolve, reject) => {
    const timer = setTimeout(() => {
      controller.abort();
      reject(new Error('The request timed out.'));
    }, timeoutMs);
    run(controller.signal)
      .then(resolve, reject)
      .finally(() => clearTimeout(timer));
  });
}
