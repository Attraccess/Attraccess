export interface MatterResource<T> {
  data: T | null;
  /** The message of the last failed load; cleared by the next success. */
  error: string | null;
  /** What the last failed load threw (to translate its code); cleared by the next success. */
  failure: unknown;
  /** True until the first load finished. A refetch does not set it again. */
  loading: boolean;
  /** When `data` was last loaded (ms), 0 before the first load. */
  updatedAt: number;
  /** Loads again now. Resolves with the data (or null on failure). */
  refetch: () => Promise<T | null>;
}
