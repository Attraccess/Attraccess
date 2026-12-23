/**
 * Runs something once although the reader asks again because it got no answer. One run per reader is remembered: a
 * reader shows one person one request at a time.
 */
export class OncePerReader<T> {
  private readonly last = new Map<number, { key: string; result: Promise<T> }>();

  /** The result of the last run when it had the same `key`; what failed is tried anew. */
  run(readerId: number, key: string, work: () => Promise<T>): Promise<T> {
    const last = this.last.get(readerId);
    if (last?.key === key) return last.result;
    const entry = { key, result: work() };
    this.last.set(readerId, entry);
    entry.result.catch(() => {
      if (this.last.get(readerId) === entry) this.last.delete(readerId);
    });
    return entry.result;
  }
}
