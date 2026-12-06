import type { StorageChange } from '@attraccess/matter-contract';
import { fromJson, Seconds, StorageDriver, toJson, type SupportedStorageTypes } from '@matter/main';
import type { MatterStorageBackend } from './backend';

/**
 * How long matter.js may buffer values it does not need written at once (the attribute cache of the devices) before it
 * writes them. Short, because the cache is what the device list shows after a restart of the plugin.
 */
const WRITE_COALESCING = Seconds(10);

const decode = (raw: string) => fromJson(raw) as SupportedStorageTypes;
/** Whether `path` is `prefix` or lies below it. */
const startsWith = (path: readonly string[], prefix: readonly string[]) =>
  prefix.length <= path.length && prefix.every((segment, index) => path[index] === segment);

function encodeValues(
  keyOrValues: string | Record<string, SupportedStorageTypes>,
  value: SupportedStorageTypes | undefined,
): Record<string, string> {
  const values = typeof keyOrValues === 'string' ? { [keyOrValues]: value } : keyOrValues;
  return Object.fromEntries(Object.entries(values).map(([key, entry]) => [key, toJson(entry as never)]));
}

/**
 * The matter.js storage driver of one namespace. Every call goes to the plugin through the backend; a write resolves
 * only after the plugin committed it, so matter.js never works with a write that could be lost.
 */
export class PluginStorageDriver extends StorageDriver {
  #initialized = false;

  constructor(
    private readonly backend: MatterStorageBackend,
    private readonly namespace: string,
  ) {
    super();
  }

  get initialized(): boolean {
    return this.#initialized;
  }

  override get writeCoalescingInterval() {
    return WRITE_COALESCING;
  }

  initialize(): void {
    this.#initialized = true;
  }

  close(): void {
    this.#initialized = false;
  }

  path(contexts: readonly string[]): string[] {
    return [this.namespace, ...contexts];
  }

  async get(contexts: string[], key: string): Promise<SupportedStorageTypes | undefined> {
    const raw = await this.backend.get(this.path(contexts), key);
    return raw === null ? undefined : decode(raw);
  }

  override async has(contexts: string[], key: string): Promise<boolean> {
    return (await this.backend.get(this.path(contexts), key)) !== null;
  }

  set(contexts: string[], values: Record<string, SupportedStorageTypes>): Promise<void>;
  set(contexts: string[], key: string, value: SupportedStorageTypes): Promise<void>;
  set(
    contexts: string[],
    keyOrValues: string | Record<string, SupportedStorageTypes>,
    value?: SupportedStorageTypes,
  ): Promise<void> {
    return this.commit([{ type: 'set', context: this.path(contexts), values: encodeValues(keyOrValues, value) }]);
  }

  delete(contexts: string[], key: string): Promise<void> {
    return this.commit([{ type: 'delete', context: this.path(contexts), key }]);
  }

  keys(contexts: string[]): Promise<string[]> {
    return this.backend.keys(this.path(contexts));
  }

  async values(contexts: string[]): Promise<Record<string, SupportedStorageTypes>> {
    const values = await this.backend.values(this.path(contexts));
    return Object.fromEntries(Object.entries(values).map(([key, raw]) => [key, decode(raw)]));
  }

  contexts(contexts: string[]): Promise<string[]> {
    return this.backend.contexts(this.path(contexts));
  }

  clearAll(contexts: string[]): Promise<void> {
    return this.commit([{ type: 'clear', context: this.path(contexts) }]);
  }

  override begin(): StorageDriver.Transaction {
    return new PluginStorageTransaction(this);
  }

  /** Writes the changes as one storage transaction. A set of no values is nothing to write. */
  commit(changes: StorageChange[]): Promise<void> {
    const effective = changes.filter((change) => change.type !== 'set' || Object.keys(change.values).length > 0);
    return effective.length === 0 ? Promise.resolve() : this.backend.commit(effective);
  }
}

/**
 * Buffers the writes of a matter.js transaction and sends them as one storage transaction, so the plugin applies all or
 * none. Reads inside the transaction see its own writes.
 */
class PluginStorageTransaction extends StorageDriver.Transaction {
  readonly #changes: StorageChange[] = [];
  readonly #driver: PluginStorageDriver;

  constructor(driver: PluginStorageDriver) {
    super(driver);
    this.#driver = driver;
  }

  override async get(contexts: string[], key: string): Promise<SupportedStorageTypes | undefined> {
    return (await this.values(contexts))[key];
  }

  override async has(contexts: string[], key: string): Promise<boolean> {
    return (await this.get(contexts, key)) !== undefined;
  }

  override async keys(contexts: string[]): Promise<string[]> {
    return Object.keys(await this.values(contexts));
  }

  override async values(contexts: string[]): Promise<Record<string, SupportedStorageTypes>> {
    const values = await this.#driver.values(contexts);
    const path = this.#driver.path(contexts).join('.');
    for (const change of this.#changes) {
      const target = change.context.join('.');
      if (change.type === 'clear') {
        if (path === target || path.startsWith(`${target}.`)) {
          for (const key of Object.keys(values)) delete values[key];
        }
      } else if (target === path) {
        if (change.type === 'delete') delete values[change.key];
        else for (const [key, raw] of Object.entries(change.values)) values[key] = decode(raw);
      }
    }
    return values;
  }

  /**
   * The contexts below `contexts` as they are once the transaction commits: a set creates its context, a clear of this
   * context or one above removes them all. A clear or delete deeper down removes a context only if nothing is left in it,
   * which is read through this same view.
   */
  override async contexts(contexts: string[]): Promise<string[]> {
    const names = new Set(await this.#driver.contexts(contexts));
    const path = this.#driver.path(contexts);
    const emptied = new Set<string>();
    for (const change of this.#changes) {
      if (change.type === 'clear' && startsWith(path, change.context)) {
        names.clear();
        continue;
      }
      if (change.context.length <= path.length || !startsWith(change.context, path)) continue;
      const name = change.context[path.length];
      if (change.type !== 'set') emptied.add(name);
      else if (Object.keys(change.values).length > 0) names.add(name);
    }
    for (const name of emptied) {
      if (names.has(name) && !(await this.#holdsAnything([...contexts, name]))) names.delete(name);
    }
    return [...names];
  }

  async #holdsAnything(contexts: string[]): Promise<boolean> {
    return (await this.keys(contexts)).length > 0 || (await this.contexts(contexts)).length > 0;
  }

  override set(contexts: string[], values: Record<string, SupportedStorageTypes>): void;
  override set(contexts: string[], key: string, value: SupportedStorageTypes): void;
  override set(
    contexts: string[],
    keyOrValues: string | Record<string, SupportedStorageTypes>,
    value?: SupportedStorageTypes,
  ): void {
    this.assertActive();
    this.#changes.push({ type: 'set', context: this.#driver.path(contexts), values: encodeValues(keyOrValues, value) });
  }

  override delete(contexts: string[], key: string): void {
    this.assertActive();
    this.#changes.push({ type: 'delete', context: this.#driver.path(contexts), key });
  }

  override clearAll(contexts: string[]): void {
    this.assertActive();
    this.#changes.push({ type: 'clear', context: this.#driver.path(contexts) });
  }

  override async commit(): Promise<void> {
    this.assertActive();
    await this.#driver.commit(this.#changes);
    await super.commit();
  }

  protected override rollback(): void {
    this.#changes.length = 0;
  }
}
