import type { StorageChange } from '@attraccess/matter-contract';

/**
 * Where matter.js data lives: the plugin's storage, reached over the storage channel. Contexts are matter.js contexts,
 * including the namespace as their first segment; values are matter.js's tagged JSON.
 */
export interface MatterStorageBackend {
  get(context: string[], key: string): Promise<string | null>;
  keys(context: string[]): Promise<string[]>;
  values(context: string[]): Promise<Record<string, string>>;
  contexts(context: string[]): Promise<string[]>;
  /** All changes or none; resolves only once they are durably stored. */
  commit(changes: StorageChange[]): Promise<void>;
}

const SEPARATOR = '.';
const joined = (context: string[]) => context.join(SEPARATOR);
const below = (candidate: string, context: string) => context === '' || candidate.startsWith(`${context}${SEPARATOR}`);

/**
 * Storage that lives only in memory: the attestation trust cache, which is rebuilt from the bundled snapshot, and the
 * tests' stand-in for the plugin.
 */
export class MemoryStorageBackend implements MatterStorageBackend {
  readonly entries = new Map<string, Map<string, string>>();

  async get(context: string[], key: string): Promise<string | null> {
    return this.entries.get(joined(context))?.get(key) ?? null;
  }

  async keys(context: string[]): Promise<string[]> {
    return [...(this.entries.get(joined(context))?.keys() ?? [])];
  }

  async values(context: string[]): Promise<Record<string, string>> {
    return Object.fromEntries(this.entries.get(joined(context)) ?? []);
  }

  async contexts(context: string[]): Promise<string[]> {
    const prefix = joined(context);
    const names = [...this.entries.keys()]
      .filter((candidate) => below(candidate, prefix))
      .map((candidate) => candidate.split(SEPARATOR)[context.length]);
    return [...new Set(names)];
  }

  async commit(changes: StorageChange[]): Promise<void> {
    for (const change of changes) this.#apply(change);
  }

  #apply(change: StorageChange): void {
    const context = joined(change.context);
    if (change.type === 'clear') {
      for (const candidate of [...this.entries.keys()]) {
        if (candidate === context || below(candidate, context)) this.entries.delete(candidate);
      }
      return;
    }
    const values = this.entries.get(context) ?? new Map<string, string>();
    if (change.type === 'delete') values.delete(change.key);
    else for (const [key, value] of Object.entries(change.values)) values.set(key, value);
    if (values.size === 0) this.entries.delete(context);
    else this.entries.set(context, values);
  }

  /** An independent copy, such as an older database dump. */
  clone(): MemoryStorageBackend {
    const copy = new MemoryStorageBackend();
    for (const [context, values] of this.entries) copy.entries.set(context, new Map(values));
    return copy;
  }
}
