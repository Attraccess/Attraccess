import {
  SERVER_SETTINGS_DEFAULTS,
  type ServerSettings,
  serverSettings,
  useServerSettings,
} from '../settings/server-settings';
import { ConfigService } from '@nestjs/config';
import type { ClusterService } from '../cluster/cluster.service';
import type { ManagedLicenseKeyState } from '../settings/license-key-storage';
import { LicenseServerSyncService } from './license-server-sync.service';
import { LicenseServerStateService } from './license-server-state.service';
import type { LicenseServerLeaderLease, LicenseServerLeaderLock } from './license-server-leader-lock.port';

/** The settings table in memory. */
export function memoryStore() {
  const values = new Map<string, string>();
  const key = (parent: string, name: string) => `${parent}.${name}`;
  const set = async (parent: string, name: string, value: string | null) => {
    if (value === null) values.delete(key(parent, name));
    else values.set(key(parent, name), value);
  };
  return {
    values,
    getPlainSetting: async (parent: string, name: string) => values.get(key(parent, name)) ?? null,
    setPlainSetting: set,
    getSecretSetting: async (parent: string, name: string) => ({
      value: values.get(key(parent, name)) ?? null,
      configured: values.has(key(parent, name)),
    }),
    setSecretSetting: set,
    forget: () => undefined,
  };
}

/** A lock shared by several services, standing for the advisory lock in PostgreSQL. */
export class FakeLock {
  holder: { onLost: () => void } | null = null;
  lock(): LicenseServerLeaderLock {
    return {
      tryAcquire: async (onLost) => {
        if (this.holder) return null;
        const holder = { onLost };
        this.holder = holder;
        const lease: LicenseServerLeaderLease = {
          release: async () => {
            if (this.holder === holder) this.holder = null;
          },
        };
        return lease;
      },
    };
  }
  /** The database connection of the holder dropped. */
  drop() {
    const { holder } = this;
    this.holder = null;
    holder?.onLost();
  }
}

export const flush = async (ms = 0) => jest.advanceTimersByTimeAsync(ms);

export type StreamHandlers = { onOpen: () => void; onKeysChanged: () => void };

/**
 * Everything a {@link LicenseServerSyncService} talks to, as fakes: a server that registers `inst-1`, has no new list,
 * and holds the event stream open until the service aborts it. Applying a list stores version 4.
 */
export function syncHarness() {
  const store = memoryStore();
  const fakeLock = new FakeLock();
  const managed: { state: ManagedLicenseKeyState | null } = { state: null };
  const stream: { handlers: StreamHandlers | null } = { handlers: null };
  const appUrl: { value: string | null } = { value: 'https://att.example' };
  const managedKeys = {
    applyKeyList: jest.fn(async (_token: string, instanceId: string, mayApply: () => boolean = () => true) => {
      if (!mayApply()) return { applied: false, reason: 'superseded' };
      managed.state = { instanceId, version: 4, keys: [] };
      return { applied: true, added: 1, removed: 0, version: 4 };
    }),
    knownVersion: jest.fn(async () => 3),
  };
  const telemetry = { reportIfDue: jest.fn(async () => undefined) };
  const client = {
    register: jest.fn(async (_url: string, _body: unknown) => ({
      instanceId: 'inst-1',
      instanceSecret: 'secret-secret-secret',
    })),
    sync: jest.fn(async (_url: string, _credentials: unknown, _body: unknown): Promise<unknown> => ({
      changed: false,
    })),
    telemetry: jest.fn(async () => ({ status: 'received' })),
    listen: jest.fn(
      (_url: string, _credentials: unknown, handlers: StreamHandlers, signal: AbortSignal) =>
        new Promise<void>((resolve) => {
          handlers.onOpen();
          stream.handlers = handlers;
          signal.addEventListener('abort', () => resolve());
        }),
    ),
  };
  const services: LicenseServerSyncService[] = [];

  const configFor = (settings: Partial<ServerSettings> = {}) => {
    useServerSettings({
      ...SERVER_SETTINGS_DEFAULTS,
      licenseServerEnabled: true,
      telemetryEnabled: true,
      ...settings,
    });
    return new ConfigService({ app: { LICENSE_SERVER_URL: 'https://ls.test' } });
  };

  const create = (
    settings: Partial<ServerSettings> = {},
    cluster?: ClusterService,
    overrides: { telemetry?: unknown } = {},
  ) => {
    const config = configFor(settings);
    const service = new LicenseServerSyncService(
      config,
      {
        // Another API node may have just saved the URL: the sync must read it past this node's settings cache.
        getUrl: async () => {
          throw new Error('The sync must read the URL with getStoredUrl');
        },
        getStoredUrl: async () => appUrl.value,
        getManagedLicenseKeyState: async () => managed.state,
      } as never,
      client as never,
      new LicenseServerStateService(store as never),
      managedKeys as never,
      (overrides.telemetry ?? telemetry) as never,
      fakeLock.lock(),
      { refresh: async () => serverSettings() } as never,
      cluster,
    );
    services.push(service);
    return service;
  };

  return {
    store,
    fakeLock,
    managed,
    appUrl,
    managedKeys,
    telemetry,
    client,
    config: configFor,
    create,
    emitKeysChanged: () => stream.handlers?.onKeysChanged(),
    state: () => new LicenseServerStateService(store as never),
    shutdown: async () => {
      for (const service of services.splice(0)) await service.onApplicationShutdown();
      useServerSettings(SERVER_SETTINGS_DEFAULTS);
    },
  };
}

export type SyncHarness = ReturnType<typeof syncHarness>;

/** A cluster of two: this node and `leader-node`, with the bus as jest mocks. */
export function fakeCluster(request: jest.Mock = jest.fn(async () => ({}))) {
  const handlers = new Map<string, () => Promise<unknown>>();
  const cluster = {
    enabled: true,
    instances: { id: 'other-node' },
    bus: { handle: jest.fn((type: string, handler: () => Promise<unknown>) => handlers.set(type, handler)), request },
  } as unknown as ClusterService;
  return { cluster, request, handlers };
}

/** Marks `leaderId` as the syncing node in the stored state. */
export async function setLeader(harness: SyncHarness, leaderId: string): Promise<void> {
  await harness.store.setPlainSetting(
    'app',
    'license_server_state',
    JSON.stringify({ connection: 'idle', leaderInstanceId: leaderId }),
  );
}
