import type {
  DeviceDescription,
  DeviceProvider,
  DeviceProviderRegistration,
  DeviceText,
} from '@attraccess/plugins-backend-sdk';
import { Injectable, Logger } from '@nestjs/common';

export interface RegisteredProvider {
  /** The plugin's name, or a core provider's: what saved nodes store as `provider`. */
  key: string;
  provider: DeviceProvider;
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

  register(key: string, provider: DeviceProvider): DeviceProviderRegistration {
    if (this.providers.has(key)) throw new Error(`The device provider "${key}" is already registered.`);
    const entry: RegisteredProvider = { key, provider, ready: false, notReady: null };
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

  /** Drops a provider that stopped without unregistering. */
  remove(key: string): void {
    if (this.providers.delete(key)) this.notify({ kind: 'unregistered', key });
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
    try {
      return await provider.describe(deviceId);
    } catch (error) {
      throw unavailable(key, provider.name, error);
    }
  }

  /** Every device of one provider. Throws while it cannot list them. */
  async list(key: string): Promise<readonly DeviceDescription[]> {
    const { provider } = this.require(key);
    try {
      return await provider.list();
    } catch (error) {
      throw unavailable(key, provider.name, error);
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
