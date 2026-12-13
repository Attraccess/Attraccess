import { Injectable } from '@nestjs/common';
import { APP_KEYS, APP_PARENT } from '../settings/constants';
import { SettingsStoreService } from '../settings/settings-store.service';

export interface LicenseServerCredentials {
  instanceId: string;
  instanceSecret: string;
}

export type LicenseServerConnection = 'registering' | 'connected-live' | 'idle' | 'unreachable';

/** The connection state every API node reports; it lives in the database, not in the memory of the leader. */
export interface LicenseServerState {
  connection: LicenseServerConnection;
  lastSyncAt?: string;
  lastError?: string;
  lastErrorAt?: string;
  /** Version of the applied managed key list (0: none). */
  keyListVersion: number;
  /** The cluster instance that currently syncs, so any node can hand "Sync now" to it. */
  leaderInstanceId?: string;
  /** The UTC day (`YYYY-MM-DD`) the last telemetry report was accepted for. */
  lastTelemetryDay?: string;
}

export const INITIAL_LICENSE_SERVER_STATE: LicenseServerState = { connection: 'registering', keyListVersion: 0 };

/** Credentials and state of the license server connection, in the settings table. */
@Injectable()
export class LicenseServerStateService {
  private writes: Promise<unknown> = Promise.resolve();

  constructor(private readonly store: SettingsStoreService) {}

  async getCredentials(): Promise<LicenseServerCredentials | null> {
    const [id, secret] = await Promise.all([
      this.store.getPlainSetting(APP_PARENT, APP_KEYS.licenseServerInstanceId),
      this.store.getSecretSetting(APP_PARENT, APP_KEYS.licenseServerInstanceSecret),
    ]);
    return id && secret.value ? { instanceId: id, instanceSecret: secret.value } : null;
  }

  async setCredentials(credentials: LicenseServerCredentials | null): Promise<void> {
    await this.store.setPlainSetting(APP_PARENT, APP_KEYS.licenseServerInstanceId, credentials?.instanceId ?? null);
    await this.store.setSecretSetting(
      APP_PARENT,
      APP_KEYS.licenseServerInstanceSecret,
      credentials?.instanceSecret ?? null,
    );
  }

  async getState(): Promise<LicenseServerState> {
    const raw = await this.store.getPlainSetting(APP_PARENT, APP_KEYS.licenseServerState);
    if (!raw) return { ...INITIAL_LICENSE_SERVER_STATE };
    try {
      return { ...INITIAL_LICENSE_SERVER_STATE, ...(JSON.parse(raw) as Partial<LicenseServerState>) };
    } catch {
      return { ...INITIAL_LICENSE_SERVER_STATE };
    }
  }

  /** Merges `patch` into the stored state; writes of one node run one after another. Keys set to `undefined` go. */
  patchState(patch: Partial<LicenseServerState>): Promise<LicenseServerState> {
    const write = this.writes.then(async () => {
      const next = { ...(await this.getState()), ...patch };
      for (const key of Object.keys(next) as (keyof LicenseServerState)[]) {
        if (next[key] === undefined) delete next[key];
      }
      await this.store.setPlainSetting(APP_PARENT, APP_KEYS.licenseServerState, JSON.stringify(next));
      return next;
    });
    this.writes = write.catch(() => undefined);
    return write;
  }
}
