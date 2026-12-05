import type { CommandResult } from '@attraccess/matter-contract';

export const OUTCOME_CACHE_TTL_MS = 10 * 60_000;
export const OUTCOME_CACHE_ENTRIES = 1_000;

/** `result` is null while the first invoke of the request is still in flight. */
type Entry = { result: CommandResult | null; storedAt: number };

/**
 * The outcomes of recent invokes by request ID, so a repeated request never invokes again. In memory and bounded: ten
 * minutes and a thousand entries.
 */
export class OutcomeCache {
  readonly #entries = new Map<string, Entry>();

  constructor(
    private readonly now: () => number = Date.now,
    private readonly ttlMs = OUTCOME_CACHE_TTL_MS,
    private readonly maxEntries = OUTCOME_CACHE_ENTRIES,
  ) {}

  get size(): number {
    return this.#entries.size;
  }

  get(requestId: string): Entry | undefined {
    this.#prune();
    return this.#entries.get(requestId);
  }

  set(requestId: string, result: CommandResult | null): void {
    this.#prune();
    if (!this.#entries.has(requestId) && this.#entries.size >= this.maxEntries) this.#evictOne();
    const storedAt = this.#entries.get(requestId)?.storedAt ?? this.now();
    this.#entries.set(requestId, { result, storedAt });
  }

  /** Entries are in insertion order, so the expired ones are at the front. */
  #prune(): void {
    const cutoff = this.now() - this.ttlMs;
    for (const [requestId, entry] of this.#entries) {
      if (entry.storedAt > cutoff) return;
      this.#entries.delete(requestId);
    }
  }

  /** The oldest settled entry goes first: one in flight is only dropped when every entry is. */
  #evictOne(): void {
    const settled = [...this.#entries].find(([, entry]) => entry.result !== null);
    const oldest = settled?.[0] ?? this.#entries.keys().next().value;
    if (oldest !== undefined) this.#entries.delete(oldest);
  }
}
