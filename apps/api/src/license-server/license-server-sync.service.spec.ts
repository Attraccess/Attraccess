import { ConfigService } from '@nestjs/config';
import { ClusterService } from '../cluster/cluster.service';
import { LicenseServerHttpError } from './license-server.client';
import { LICENSE_SERVER_TIMING, LicenseServerSyncService } from './license-server-sync.service';
import { LicenseServerStateService } from './license-server-state.service';
import type { LicenseServerLeaderLease, LicenseServerLeaderLock } from './license-server-leader-lock.port';

/** The settings table in memory. */
function memoryStore() {
  const values = new Map<string, string>();
  const key = (parent: string, name: string) => `${parent}.${name}`;
  return {
    getPlainSetting: async (parent: string, name: string) => values.get(key(parent, name)) ?? null,
    setPlainSetting: async (parent: string, name: string, value: string | null) => {
      if (value === null) values.delete(key(parent, name));
      else values.set(key(parent, name), value);
    },
    getSecretSetting: async (parent: string, name: string) => ({
      value: values.get(key(parent, name)) ?? null,
      configured: values.has(key(parent, name)),
    }),
    setSecretSetting: async (parent: string, name: string, value: string | null) => {
      if (value === null) values.delete(key(parent, name));
      else values.set(key(parent, name), value);
    },
  };
}

/** A lock shared by several services, standing for the advisory lock in PostgreSQL. */
class FakeLock {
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

const flush = async (ms = 0) => jest.advanceTimersByTimeAsync(ms);

describe('LicenseServerSyncService', () => {
  let store: ReturnType<typeof memoryStore>;
  let fakeLock: FakeLock;
  let client: {
    register: jest.Mock;
    sync: jest.Mock;
    telemetry: jest.Mock;
    listen: jest.Mock;
  };
  let managedKeys: { applyKeyList: jest.Mock; knownVersion: jest.Mock };
  let telemetry: { reportIfDue: jest.Mock };
  let emitKeysChanged: () => void;
  const services: LicenseServerSyncService[] = [];

  const create = (env: Record<string, unknown> = {}, cluster?: ClusterService) => {
    const config = new ConfigService({
      app: { LICENSE_SERVER_ENABLED: true, TELEMETRY_ENABLED: true, LICENSE_SERVER_URL: 'https://ls.test', ...env },
    });
    const service = new LicenseServerSyncService(
      config,
      { getUrl: async () => 'https://att.example' } as never,
      client as never,
      new LicenseServerStateService(store as never),
      managedKeys as never,
      telemetry as never,
      fakeLock.lock(),
      cluster,
    );
    services.push(service);
    return service;
  };

  beforeEach(() => {
    jest.useFakeTimers();
    jest.spyOn(console, 'log').mockImplementation(() => undefined);
    store = memoryStore();
    fakeLock = new FakeLock();
    managedKeys = {
      applyKeyList: jest.fn(async () => ({ applied: true, added: 1, removed: 0, version: 4 })),
      knownVersion: jest.fn(async () => 3),
    };
    telemetry = { reportIfDue: jest.fn(async () => undefined) };
    client = {
      register: jest.fn(async () => ({ instanceId: 'inst-1', instanceSecret: 'secret-secret-secret' })),
      sync: jest.fn(async () => ({ changed: false })),
      telemetry: jest.fn(),
      // The stream stays open until the service aborts it.
      listen: jest.fn(
        (
          _url: string,
          _credentials: unknown,
          handlers: { onOpen: () => void; onKeysChanged: () => void },
          signal: AbortSignal,
        ) =>
          new Promise<void>((resolve) => {
            handlers.onOpen();
            emitKeysChanged = handlers.onKeysChanged;
            signal.addEventListener('abort', () => resolve());
          }),
      ),
    };
  });

  afterEach(async () => {
    for (const service of services.splice(0)) await service.onApplicationShutdown();
    jest.useRealTimers();
    jest.restoreAllMocks();
  });

  it('makes no request and starts nothing when the license server is disabled', async () => {
    const service = create({ LICENSE_SERVER_ENABLED: false });
    service.onApplicationBootstrap();
    await flush(2 * LICENSE_SERVER_TIMING.syncIntervalMs);
    expect(client.register).not.toHaveBeenCalled();
    expect(client.sync).not.toHaveBeenCalled();
    expect(client.listen).not.toHaveBeenCalled();
    expect(fakeLock.holder).toBeNull();
    expect(jest.getTimerCount()).toBe(0);
    await expect(service.getStatus()).resolves.toMatchObject({
      enabled: false,
      connection: 'disabled',
      telemetryEnabled: false,
    });
    await expect(service.syncNow()).resolves.toMatchObject({ connection: 'disabled' });
    expect(client.sync).not.toHaveBeenCalled();
  });

  it('does not block startup: bootstrap returns before anything is requested', async () => {
    const service = create();
    service.onApplicationBootstrap();
    expect(client.register).not.toHaveBeenCalled();
    await flush();
    expect(client.register).toHaveBeenCalledTimes(1);
  });

  it('registers, syncs with the app url and known version, applies the list and reports connected', async () => {
    client.sync.mockResolvedValue({ changed: true, keyList: 'token' });
    const service = create();
    service.onApplicationBootstrap();
    await flush();

    expect(client.register).toHaveBeenCalledWith(
      'https://ls.test',
      expect.objectContaining({ url: 'https://att.example', protocolVersion: 1 }),
    );
    expect(client.sync).toHaveBeenCalledWith(
      'https://ls.test',
      { instanceId: 'inst-1', instanceSecret: 'secret-secret-secret' },
      expect.objectContaining({ url: 'https://att.example', knownKeyListVersion: 3 }),
    );
    expect(managedKeys.applyKeyList).toHaveBeenCalledWith('token', 'inst-1');
    expect(telemetry.reportIfDue).toHaveBeenCalled();
    await expect(service.getStatus()).resolves.toMatchObject({
      enabled: true,
      instanceId: 'inst-1',
      connection: 'connected-live',
      keyListVersion: 4,
      lastError: null,
    });
    expect((await service.getStatus()).lastSyncAt).not.toBeNull();
  });

  it('syncs again on a keys-changed event and at the hourly fallback', async () => {
    const service = create();
    service.onApplicationBootstrap();
    await flush();
    // The first sync, and the catch-up sync when the event stream opens: a change announced before it was never heard.
    expect(client.sync).toHaveBeenCalledTimes(2);

    emitKeysChanged();
    await flush();
    expect(client.sync).toHaveBeenCalledTimes(3);

    await flush(LICENSE_SERVER_TIMING.syncIntervalMs);
    expect(client.sync).toHaveBeenCalledTimes(4);
    expect(client.register).toHaveBeenCalledTimes(1);
  });

  it('syncs again for an event that arrives while a sync is running, and once for a burst before it starts', async () => {
    const service = create();
    service.onApplicationBootstrap();
    await flush();
    expect(client.sync).toHaveBeenCalledTimes(2);

    // The running sync has fetched its answer already when the next change is announced.
    let finish: () => void = () => undefined;
    client.sync.mockImplementationOnce(() => new Promise((resolve) => (finish = () => resolve({ changed: false }))));
    emitKeysChanged();
    await flush();
    expect(client.sync).toHaveBeenCalledTimes(3);
    emitKeysChanged();
    emitKeysChanged();
    finish();
    await flush();
    expect(client.sync).toHaveBeenCalledTimes(4);
  });

  it('reports "unreachable" when the event stream cannot connect, and "connected" again once it opens', async () => {
    client.listen.mockImplementationOnce(() => Promise.reject(new Error('fetch failed')));
    const service = create();
    service.onApplicationBootstrap();
    await flush();
    expect(await service.getStatus()).toMatchObject({ connection: 'unreachable', lastError: 'fetch failed' });
    expect((await service.getStatus()).lastErrorAt).not.toBeNull();

    await flush(LICENSE_SERVER_TIMING.initialReconnectMs);
    expect(client.listen).toHaveBeenCalledTimes(2);
    expect(await service.getStatus()).toMatchObject({
      connection: 'connected-live',
      lastError: null,
      lastErrorAt: null,
    });
  });

  it('keeps the state and backs off while the server is unreachable, without spamming', async () => {
    client.register.mockRejectedValue(new Error('fetch failed'));
    const warn = jest.spyOn(service_logger(), 'warn').mockImplementation(() => undefined);
    const service = create();
    service.onApplicationBootstrap();
    await flush();
    expect(client.register).toHaveBeenCalledTimes(1);
    await expect(service.getStatus()).resolves.toMatchObject({ connection: 'unreachable', lastError: 'fetch failed' });

    // 30 s, 60 s, 120 s, ...
    await flush(LICENSE_SERVER_TIMING.initialRetryMs);
    expect(client.register).toHaveBeenCalledTimes(2);
    await flush(LICENSE_SERVER_TIMING.initialRetryMs);
    expect(client.register).toHaveBeenCalledTimes(2);
    await flush(LICENSE_SERVER_TIMING.initialRetryMs);
    expect(client.register).toHaveBeenCalledTimes(3);
    // The same error is logged once.
    expect(warn).toHaveBeenCalledTimes(1);

    // The server comes back.
    client.register.mockResolvedValue({ instanceId: 'inst-1', instanceSecret: 'secret-secret-secret' });
    await flush(4 * LICENSE_SERVER_TIMING.initialRetryMs);
    await expect(service.getStatus()).resolves.toMatchObject({ connection: 'connected-live', lastError: null });
  });

  it('keeps the last sync time and the managed state when a later sync fails', async () => {
    const service = create();
    service.onApplicationBootstrap();
    await flush();
    const { lastSyncAt } = await service.getStatus();
    client.sync.mockRejectedValue(new Error('HTTP 502'));
    await service.syncNow();
    await expect(service.getStatus()).resolves.toMatchObject({
      connection: 'unreachable',
      lastError: 'HTTP 502',
      lastSyncAt,
      keyListVersion: 0,
    });
    expect(managedKeys.applyKeyList).not.toHaveBeenCalled();
  });

  it('discards the credentials on a 401 and registers again at the next attempt', async () => {
    client.sync.mockRejectedValueOnce(new LicenseServerHttpError(401, 'HTTP 401'));
    client.register
      .mockResolvedValueOnce({ instanceId: 'inst-1', instanceSecret: 'secret-secret-secret' })
      .mockResolvedValueOnce({ instanceId: 'inst-2', instanceSecret: 'other-secret-secret' });
    const service = create();
    service.onApplicationBootstrap();
    await flush();
    await expect(service.getStatus()).resolves.toMatchObject({ connection: 'registering', instanceId: null });
    expect(managedKeys.applyKeyList).not.toHaveBeenCalled();

    await flush(LICENSE_SERVER_TIMING.initialRetryMs);
    expect(client.register).toHaveBeenCalledTimes(2);
    await expect(service.getStatus()).resolves.toMatchObject({ instanceId: 'inst-2', connection: 'connected-live' });
  });

  it('registers again soon after the server forgot a running instance, not at the hourly sync', async () => {
    client.listen.mockRejectedValueOnce(new LicenseServerHttpError(401, 'HTTP 401'));
    client.sync
      .mockResolvedValueOnce({ changed: false })
      .mockRejectedValueOnce(new LicenseServerHttpError(401, 'HTTP 401'));
    client.register
      .mockResolvedValueOnce({ instanceId: 'inst-1', instanceSecret: 'secret-secret-secret' })
      .mockResolvedValueOnce({ instanceId: 'inst-2', instanceSecret: 'other-secret-secret' });
    const service = create();
    service.onApplicationBootstrap();
    await flush();
    await expect(service.getStatus()).resolves.toMatchObject({ connection: 'registering', instanceId: null });

    await flush(LICENSE_SERVER_TIMING.initialReconnectMs);
    expect(client.register).toHaveBeenCalledTimes(2);
    await expect(service.getStatus()).resolves.toMatchObject({ instanceId: 'inst-2', lastError: null });
  });

  it('reports telemetry through the same cycle, so it follows the hourly sync', async () => {
    const service = create();
    service.onApplicationBootstrap();
    await flush(LICENSE_SERVER_TIMING.syncIntervalMs);
    // The first sync, the catch-up sync when the event stream opens, and the hourly one.
    expect(telemetry.reportIfDue).toHaveBeenCalledTimes(3);
    expect((await service.getStatus()).telemetryEnabled).toBe(true);
  });

  it('only one node syncs; the other waits and takes over when the leader loses the lock', async () => {
    const a = create();
    const b = create();
    a.onApplicationBootstrap();
    b.onApplicationBootstrap();
    await flush();
    expect(client.register).toHaveBeenCalledTimes(1);
    expect(client.listen).toHaveBeenCalledTimes(1);

    const syncsBefore = client.sync.mock.calls.length;
    fakeLock.drop();
    await flush();
    // The old leader stopped at once: its stream is aborted and its timers are gone.
    expect(client.listen.mock.calls[0][3].aborted).toBe(true);

    await flush(LICENSE_SERVER_TIMING.electionMs);
    // One of them leads again (the first to try), with a stream of its own; never both.
    expect(client.listen).toHaveBeenCalledTimes(2);
    expect(client.sync.mock.calls.length).toBeGreaterThan(syncsBefore);
    await flush(LICENSE_SERVER_TIMING.syncIntervalMs);
    const syncs = client.sync.mock.calls.length;
    await flush(LICENSE_SERVER_TIMING.syncIntervalMs);
    expect(client.sync.mock.calls.length - syncs).toBe(1);
    expect(fakeLock.holder).not.toBeNull();
  });

  it('hands "Sync now" from a node without the lock to the leader through the cluster', async () => {
    const leader = create();
    leader.onApplicationBootstrap();
    await flush();
    await store.setPlainSetting(
      'app',
      'license_server_state',
      JSON.stringify({ connection: 'idle', keyListVersion: 0, leaderInstanceId: 'leader-node' }),
    );

    const request = jest.fn(async () => ({}));
    const cluster = {
      enabled: true,
      instances: { id: 'other-node' },
      bus: { handle: jest.fn(), request },
    } as unknown as ClusterService;
    const follower = create({}, cluster);
    follower.onApplicationBootstrap();
    await flush();
    await follower.syncNow();
    expect(request).toHaveBeenCalledWith('leader-node', 'license-server.sync-now', {}, expect.any(Number));
  });

  it('answers 503 for "Sync now" when no node leads', async () => {
    const service = create();
    await expect(service.syncNow()).rejects.toMatchObject({ status: 503 });
  });
});

function service_logger() {
  // The service logs through Nest's Logger; spy on its prototype.
  return jest.requireActual<typeof import('@nestjs/common')>('@nestjs/common').Logger.prototype;
}
