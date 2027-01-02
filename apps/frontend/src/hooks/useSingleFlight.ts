import { useRef } from 'react';

/**
 * Lets only one request run at a time. A mutation's `isPending` only reaches the button after a render,
 * so a fast double press would otherwise send the request twice: a second key pair silently replacing
 * the first, or an error about the change the first request has just made.
 *
 * The guard waits on the request's own promise (`mutateAsync`), not on per-call `onSettled`
 * callbacks: those belong to the mutation observer, and `reset()` (run when a dialog opens) detaches
 * it, so a request still running at that point would never release the guard.
 *
 * Returns the running request, also to the second press, so that a dialog can stay open until it is done. The promise
 * never rejects: it resolves to `undefined` when the request fails.
 */
export function useSingleFlight() {
  const running = useRef<Promise<unknown> | null>(null);
  return <T>(start: () => Promise<T>): Promise<T | undefined> => {
    running.current ??= start()
      // The mutation's own `error` and `onError` report the failure; the guard only needs to release.
      .catch(() => undefined)
      .finally(() => {
        running.current = null;
      });
    return running.current as Promise<T | undefined>;
  };
}
