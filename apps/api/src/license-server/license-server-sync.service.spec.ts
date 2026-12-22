import { LicenseServerHttpError } from './license-server.client';
import { LICENSE_SERVER_TIMING } from './license-server-sync.service';
import { fakeCluster, flush, setLeader, syncHarness, type SyncHarness } from './license-server-sync.test-fixture';

describe('LicenseServerSyncService', () => {
  let h: SyncHarness;
  let client: SyncHarness['client'];
  let managedKeys: SyncHarness['managedKeys'];
  let telemetry: SyncHarness['telemetry'];
  let create: SyncHarness['create'];
  let emitKeysChanged: () => void;

  beforeEach(() => {
    jest.useFakeTimers();
    jest.spyOn(console, 'log').mockImplementation(() => undefined);
    // No jitter: every delay is its full length (see the robustness spec for the jitter itself).
    jest.spyOn(Math, 'random').mockReturnValue(1);
    h = syncHarness();
    ({ client, managedKeys, telemetry, create, emitKeysChanged } = h);
  });

  afterEach(async () => {
    await h.shutdown();
    jest.useRealTimers();
    jest.restoreAllMocks();
  });

  it('makes no request and starts nothing when the license server is disabled', async () => {
    const service = create({ licenseServerEnabled: false });
    service.onApplicationBootstrap();
    await flush(2 * LICENSE_SERVER_TIMING.syncIntervalMs);
    expect(client.register).not.toHaveBeenCalled();
    expect(client.sync).not.toHaveBeenCalled();
    expect(client.listen).not.toHaveBeenCalled();
    expect(h.fakeLock.holder).toBeNull();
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
    expect(managedKeys.applyKeyList).toHaveBeenCalledWith('token', 'inst-1', expect.any(Function));
    expect(telemetry.reportIfDue).toHaveBeenCalled();
    await expect(service.getStatus()).resolves.toMatchObject({
      enabled: true,
      instanceId: 'inst-1',
      connection: 'connected-live',
      keyListVersion: 4,
      lastError: null,
      lastErrorCode: null,
    });
    expect((await service.getStatus()).lastSyncAt).not.toBeNull();
  });

  it('syncs again on a keys-changed event and at the hourly fallback', async () => {
    const service = create();
    service.onApplicationBootstrap();
    await flush();
    // The first sync, and the catch-up sync when the event stream opens: a change announced before it was never heard.
    expect(client.sync).toHaveBeenCalledTimes(2);

    // Event syncs keep their spacing: this one waits until 30 s after the catch-up.
    emitKeysChanged();
    await flush();
    expect(client.sync).toHaveBeenCalledTimes(2);
    await flush(LICENSE_SERVER_TIMING.minEventSyncSpacingMs);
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
    await flush(LICENSE_SERVER_TIMING.minEventSyncSpacingMs);

    // The running sync has fetched its answer already when the next change is announced.
    let finish: () => void = () => undefined;
    client.sync.mockImplementationOnce(() => new Promise((resolve) => (finish = () => resolve({ changed: false }))));
    emitKeysChanged();
    await flush();
    expect(client.sync).toHaveBeenCalledTimes(3);
    emitKeysChanged();
    emitKeysChanged();
    finish();
    await flush(LICENSE_SERVER_TIMING.minEventSyncSpacingMs);
    expect(client.sync).toHaveBeenCalledTimes(4);
  });

  it('reports "unreachable" when the event stream cannot connect, and "connected" again once it opens', async () => {
    client.listen.mockImplementationOnce(() => Promise.reject(new Error('fetch failed')));
    const service = create();
    service.onApplicationBootstrap();
    await flush();
    expect(await service.getStatus()).toMatchObject({
      connection: 'unreachable',
      lastError: 'fetch failed',
      lastErrorCode: 'other',
    });
    expect((await service.getStatus()).lastErrorAt).not.toBeNull();

    await flush(LICENSE_SERVER_TIMING.initialReconnectMs);
    expect(client.listen).toHaveBeenCalledTimes(2);
    expect(await service.getStatus()).toMatchObject({
      connection: 'connected-live',
      lastError: null,
      lastErrorCode: null,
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
    client.sync.mockResolvedValueOnce({ changed: true, keyList: 'token' });
    const service = create();
    service.onApplicationBootstrap();
    await flush();
    const { lastSyncAt, keyListVersion } = await service.getStatus();
    expect(keyListVersion).toBe(4);
    client.sync.mockRejectedValue(new LicenseServerHttpError(502, 'HTTP 502'));
    await service.syncNow();
    await expect(service.getStatus()).resolves.toMatchObject({
      connection: 'unreachable',
      lastError: 'HTTP 502',
      lastErrorCode: 'http-error',
      lastSyncAt,
      keyListVersion: 4,
    });
    expect(managedKeys.applyKeyList).toHaveBeenCalledTimes(1);
  });

  it('discards the credentials on a 401 and registers again at the next attempt', async () => {
    client.sync.mockRejectedValueOnce(new LicenseServerHttpError(401, 'HTTP 401'));
    client.register
      .mockResolvedValueOnce({ instanceId: 'inst-1', instanceSecret: 'secret-secret-secret' })
      .mockResolvedValueOnce({ instanceId: 'inst-2', instanceSecret: 'other-secret-secret' });
    const service = create();
    service.onApplicationBootstrap();
    await flush();
    await expect(service.getStatus()).resolves.toMatchObject({
      connection: 'registering',
      instanceId: null,
      lastErrorCode: 'unauthorized',
    });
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
    h.fakeLock.drop();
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
    expect(h.fakeLock.holder).not.toBeNull();
  });

  it('hands "Sync now" from a node without the lock to the leader through the cluster', async () => {
    const leader = create();
    leader.onApplicationBootstrap();
    await flush();
    await setLeader(h, 'leader-node');

    const { cluster, request } = fakeCluster();
    const follower = create({}, cluster);
    follower.onApplicationBootstrap();
    await flush();
    await follower.syncNow();
    expect(request).toHaveBeenCalledWith(
      'leader-node',
      'license-server.sync-now',
      {},
      LICENSE_SERVER_TIMING.syncNowTimeoutMs,
    );
    // Longer than a cycle that runs first plus a cycle of its own, each with three requests of 15 s.
    expect(LICENSE_SERVER_TIMING.syncNowTimeoutMs).toBeGreaterThan(2 * 3 * 15_000);
  });

  it('answers 503 for "Sync now" when the leader does not answer the hand-off', async () => {
    await setLeader(h, 'leader-node');
    const { cluster } = fakeCluster(jest.fn().mockRejectedValue(new Error('timed out')));
    const follower = create({}, cluster);
    await expect(follower.syncNow()).rejects.toMatchObject({ status: 503 });
  });

  it('runs a handed "Sync now" on the leader, and refuses it on a node that does not lead', async () => {
    const { cluster, handlers } = fakeCluster();
    const leader = create({}, cluster);
    leader.onApplicationBootstrap();
    await flush();
    const syncs = client.sync.mock.calls.length;
    await expect(handlers.get('license-server.sync-now')?.()).resolves.toEqual({});
    expect(client.sync).toHaveBeenCalledTimes(syncs + 1);

    const other = fakeCluster();
    const follower = create({}, other.cluster);
    follower.onApplicationBootstrap();
    await flush();
    await expect(other.handlers.get('license-server.sync-now')?.()).rejects.toThrow('does not hold');
    expect(client.sync).toHaveBeenCalledTimes(syncs + 1);
  });

  it('answers 503 for "Sync now" when no node leads', async () => {
    const service = create();
    await expect(service.syncNow()).rejects.toMatchObject({ status: 503 });
  });

  it('follows the setting while the server runs: nothing before the decision, nothing after it is turned off', async () => {
    const service = create({ licenseServerEnabled: null, telemetryEnabled: null });
    service.onApplicationBootstrap();
    await flush(2 * LICENSE_SERVER_TIMING.syncIntervalMs);
    expect(client.register).not.toHaveBeenCalled();

    h.config();
    service.followSettings();
    await flush();
    expect(client.register).toHaveBeenCalledTimes(1);
    expect(client.listen).toHaveBeenCalledTimes(1);

    h.config({ licenseServerEnabled: false });
    service.followSettings();
    await flush();
    const syncs = client.sync.mock.calls.length;
    await flush(3 * LICENSE_SERVER_TIMING.syncIntervalMs);
    expect(client.sync).toHaveBeenCalledTimes(syncs);
    expect(client.listen.mock.calls[0][3].aborted).toBe(true);
  });
});

function service_logger() {
  // The service logs through Nest's Logger; spy on its prototype.
  return jest.requireActual<typeof import('@nestjs/common')>('@nestjs/common').Logger.prototype;
}
