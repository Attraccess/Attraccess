import type {
  DeviceDescription,
  DeviceProvider,
  DeviceProviderRegistration,
  DeviceText,
} from '@attraccess/plugins-backend-sdk';
import { Injectable, Logger } from '@nestjs/common';
import { checkedDescription } from './model/description-check';

export interface RegisteredProvider {
  /** The plugin's name, or a core provider's: what saved nodes store as `provider`. */
  key: string;
  provider: DeviceProvider;
  /** The plugin that registered it; null for Attraccess itself. */
  owner: string | null;
  /** The plugin's version; empty for Attraccess itself. */
  version: string;
  ready: boolean;
  /** Why it is not ready, when it said so. */
  notReady: DeviceText | null;
}

export type ProviderChange = { kind: 'registered' | 'unregistered' | 'ready' | 'changed'; key: string };

/** Thrown when nobody can say anything about a device now: its provider is missing or cannot be asked. */
export class DeviceProviderUnavailableError extends Error {
  constructor(
    readonly provider: string,
    readonly reason: 'provider_missing' | 'provider_unavailable',
    message: string,
    options?: ErrorOptions,
  ) {
    super(message, options);
    this.name = 'DeviceProviderUnavailableError';
  }
}

/** Who offers devices on this instance right now. Plugins come and go; saved flows keep naming them. */
@Injectable()
export class DeviceProviderRegistry {
  private readonly logger = new Logger(DeviceProviderRegistry.name);
  private readonly providers = new Map<string, RegisteredProvider>();
  private readonly listeners = new Set<(change: ProviderChange) => void>();

  register(
    key: string,
    provider: DeviceProvider,
    owner: string | null = null,
    version = '',
  ): DeviceProviderRegistration {
    if (this.providers.has(key)) throw new Error(`The device provider "${key}" is already registered.`);
    const entry: RegisteredProvider = { key, provider, owner, version, ready: false, notReady: null };
    this.providers.set(key, entry);
    this.notify({ kind: 'registered', key });
    const isCurrent = () => this.providers.get(key) === entry;
    return {
      setReady: (ready, reason) => {
        if (!isCurrent()) return;
        const notReady = ready ? null : (reason ?? null);
        if (entry.ready === ready && entry.notReady?.en === notReady?.en) return;
        entry.ready = ready;
        entry.notReady = notReady;
        this.notify({ kind: 'ready', key });
      },
      changed: () => {
        if (isCurrent()) this.notify({ kind: 'changed', key });
      },
      unregister: () => {
        if (!isCurrent()) return;
        this.providers.delete(key);
        this.notify({ kind: 'unregistered', key });
      },
    };
  }

  /** Drops what a plugin registered when it stopped without unregistering. Leaves the providers of everybody else. */
  removeOf(owner: string): void {
    for (const { key } of this.all().filter((entry) => entry.owner === owner)) {
      this.providers.delete(key);
      this.notify({ kind: 'unregistered', key });
    }
  }

  onChange(listener: (change: ProviderChange) => void): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  get(key: string): RegisteredProvider | null {
    return this.providers.get(key) ?? null;
  }

  all(): RegisteredProvider[] {
    return [...this.providers.values()];
  }

  /** The device, or null when its provider says it no longer exists. Throws while nobody can say. */
  async describe(key: string, deviceId: string): Promise<DeviceDescription | null> {
    const { provider } = this.require(key);
    const description = await this.asked(key, provider, () => provider.describe(deviceId));
    return description && this.checked(key, provider, () => checkedDescription(description));
  }

  /** Every device of one provider. Throws while it cannot list them. */
  async list(key: string): Promise<readonly DeviceDescription[]> {
    const { provider } = this.require(key);
    const devices = await this.asked(key, provider, () => provider.list());
    return this.checked(key, provider, () => devices.map(checkedDescription));
  }

  private async asked<T>(key: string, { name }: DeviceProvider, ask: () => Promise<T>): Promise<T> {
    try {
      return await ask();
    } catch (error) {
      throw unavailable(key, name, error);
    }
  }

  /** A provider that describes its devices wrongly cannot be used, but must not break the others. */
  private checked<T>(key: string, { name }: DeviceProvider, check: () => T): T {
    try {
      return check();
    } catch (error) {
      this.logger.error(`The devices of ${name} ("${key}") cannot be used: ${String(error)}`);
      throw unavailable(key, name, error);
    }
  }

  require(key: string): RegisteredProvider {
    const entry = this.providers.get(key);
    if (entry) return entry;
    throw new DeviceProviderUnavailableError(
      key,
      'provider_missing',
      `The devices of "${key}" are not available: the plugin is missing, disabled or not licensed.`,
    );
  }

  private notify(change: ProviderChange): void {
    for (const listener of [...this.listeners]) {
      try {
        listener(change);
      } catch (error) {
        this.logger.error(`A change of the device provider "${change.key}" could not be handled`, stackOf(error));
      }
    }
  }
}

const stackOf = (error: unknown) => (error instanceof Error ? error.stack : String(error));

function unavailable(key: string, name: string, error: unknown): DeviceProviderUnavailableError {
  const detail = error instanceof Error && error.message ? `: ${error.message}` : '.';
  return new DeviceProviderUnavailableError(
    key,
    'provider_unavailable',
    `${name} cannot be asked for its devices now${detail}`,
    { cause: error },
  );
}
