// Time limits on steps matter.js cannot cancel. No matter.js import here, so unit tests can use them.

/** How long a removal, share or command keeps listening after its reply for a step it could not cancel to settle. */
export const LATE_SETTLE_MS = 30_000;

/**
 * Waits up to `ms` for `work` to settle. `fulfilled` carries its value; `pending` means it is still running (its
 * outcome is unknown); `rejected` means it failed.
 */
export async function settleWithin<T>(
  work: Promise<T>,
  ms: number,
): Promise<{ state: 'fulfilled'; value: T } | { state: 'rejected' | 'pending' }> {
  let timer: NodeJS.Timeout | undefined;
  const pending = new Promise<{ state: 'pending' }>((resolve) => {
    timer = setTimeout(() => resolve({ state: 'pending' }), ms);
    timer.unref();
  });
  try {
    return await Promise.race([
      work.then(
        (value) => ({ state: 'fulfilled' as const, value }),
        () => ({ state: 'rejected' as const }),
      ),
      pending,
    ]);
  } finally {
    clearTimeout(timer);
  }
}
export class StepTimeout extends Error {}

export const isStepTimeout = (error: unknown) => error instanceof StepTimeout;

/**
 * Rejects with a `StepTimeout` after `ms`, or when `signal` aborts (at once if it already has). The work is not
 * cancelled: a caller that started a change on the device must still wait for `work` to learn its outcome.
 */
export function withTimeout<T>(work: Promise<T>, ms: number, signal?: AbortSignal): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    // The work may fail after the race is over; nobody is listening then.
    work.catch(() => undefined);
    if (signal?.aborted) return reject(new StepTimeout());
    const timer = setTimeout(() => reject(new StepTimeout()), ms);
    const onAbort = () => reject(new StepTimeout());
    signal?.addEventListener('abort', onAbort, { once: true });
    work.then(resolve, reject).finally(() => {
      clearTimeout(timer);
      signal?.removeEventListener('abort', onAbort);
    });
  });
}
