// Web Bluetooth has no timeouts of its own: on macOS a connection attempt to a
// device that does not answer stays pending for good.

/** Settles like `action`, or rejects with `onTimeout()` once `ms` have passed. A later result is ignored. */
export function withDeadline<T>(ms: number, action: () => Promise<T>, onTimeout: () => Error): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const timer = setTimeout(() => reject(onTimeout()), ms);
    action()
      .then(resolve, reject)
      .finally(() => clearTimeout(timer));
  });
}
