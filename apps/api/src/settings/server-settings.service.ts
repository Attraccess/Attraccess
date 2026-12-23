import { Injectable, Logger, OnApplicationShutdown, OnModuleInit, Optional } from '@nestjs/common';
import { EventEmitter2 } from '@nestjs/event-emitter';
import { parseTrustedOrigins } from '../common/security/trusted-origins';
import {
  parseServerSettings,
  SERVER_KEYS,
  SERVER_PARENT,
  type ServerSettings,
  serverSettings,
  type StoredServerSettings,
  storedServerSetting,
  useServerSettings,
} from './server-settings';
import { SettingsStoreService } from './settings-store.service';

/** Emitted on every node when its server settings changed: saved here, or read after another node saved them. */
export const SERVER_SETTINGS_CHANGED_EVENT = 'settings.server-changed';

/** How long a change made on another API node takes to arrive at most. */
export const SERVER_SETTINGS_REFRESH_MS = 30_000;

const NAMES = Object.keys(SERVER_KEYS) as (keyof ServerSettings)[];

const normalizedOrigins = (origins: string[] | undefined): string[] | undefined =>
  origins && [...new Set(parseTrustedOrigins(origins, () => undefined))];

/** Loads the server settings, saves them, and follows changes other API nodes make. */
@Injectable()
export class ServerSettingsService implements OnModuleInit, OnApplicationShutdown {
  private readonly logger = new Logger(ServerSettingsService.name);
  private timer: NodeJS.Timeout | null = null;
  private started = 0;
  private applied = 0;

  constructor(
    private readonly store: SettingsStoreService,
    @Optional() private readonly events?: EventEmitter2,
  ) {}

  async onModuleInit(): Promise<void> {
    // Not caught: a server that cannot read these must not start with the defaults instead.
    await this.refresh();
    this.timer = setInterval(() => {
      this.refresh().catch((error: Error) =>
        this.logger.warn(`Could not read the server settings (${error.message}); keeping the last ones.`),
      );
    }, SERVER_SETTINGS_REFRESH_MS);
    this.timer.unref?.();
  }

  onApplicationShutdown(): void {
    if (this.timer) clearInterval(this.timer);
    this.timer = null;
  }

  /** Reads the settings as stored now, past every cache. */
  async refresh(): Promise<Readonly<ServerSettings>> {
    const read = ++this.started;
    const stored = {} as StoredServerSettings;
    await Promise.all(
      NAMES.map(async (name) => {
        this.store.forget(SERVER_PARENT, SERVER_KEYS[name]);
        stored[name] = await this.store.getPlainSetting(SERVER_PARENT, SERVER_KEYS[name]);
      }),
    );
    // Reads can overtake each other: an older one must not bring back what was replaced since.
    if (read < this.applied) return serverSettings();
    this.applied = read;
    const next = parseServerSettings(stored);
    const changed = JSON.stringify(next) !== JSON.stringify(serverSettings());
    useServerSettings(next);
    if (changed) this.events?.emit(SERVER_SETTINGS_CHANGED_EVENT);
    return next;
  }

  /** Stores the given (validated) settings; the others stay. */
  async update(update: Partial<ServerSettings>): Promise<void> {
    for (const name of NAMES) {
      const value = name === 'trustedOrigins' ? normalizedOrigins(update.trustedOrigins) : update[name];
      if (value === undefined) continue;
      await this.store.setPlainSetting(SERVER_PARENT, SERVER_KEYS[name], storedServerSetting(value));
    }
    await this.refresh();
  }
}
