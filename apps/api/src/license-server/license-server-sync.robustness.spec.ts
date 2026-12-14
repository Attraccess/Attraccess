import { LicenseServerError } from './license-server-errors';
import { LICENSE_SERVER_TIMING, withJitter } from './license-server-sync.service';
import { fakeCluster, flush, setLeader, syncHarness, type SyncHarness } from './license-server-sync.test-fixture';
import { TelemetryReporter } from './telemetry-reporter.service';

describe('LicenseServerSyncService robustness', () => {
  let h: SyncHarness;
  let random: jest.SpyInstance;

  beforeEach(() => {
    jest.useFakeTimers();
    jest.spyOn(console, 'log').mockImplementation(() => undefined);
    jest.spyOn(console, 'warn').mockImplementation(() => undefined);
    random = jest.spyOn(Math, 'random').mockReturnValue(1);
    h = syncHarness();
  });

  afterEach(async () => {
    await h.shutdown();
    jest.useRealTimers();
    jest.restoreAllMocks();
  });

  const lead = async (service = h.create()) => {
    service.onApplicationBootstrap();
    await flush();
    return service;
  };

  describe('jitter', () => {
    it('spreads a delay over its upper half', () => {
      expect(withJitter(30_000, () => 0)).toBe(15_000);
      expect(withJitter(30_000, () => 0.5)).toBe(22_500);
      expect(withJitter(30_000, () => 0.999_999)).toBe(30_000);
    });

    it('applies to the startup retries', async () => {
      random.mockReturnValue(0);
      h.client.register.mockRejectedValueOnce(new Error('down'));
      await lead();
      await flush(LICENSE_SERVER_TIMING.initialRetryMs / 2 - 1);
      expect(h.client.register).toHaveBeenCalledTimes(1);
      await flush(1);
      expect(h.client.register).toHaveBeenCalledTimes(2);
    });

    it('applies to the stream reconnects', async () => {
      random.mockReturnValue(0);
      h.client.listen.mockRejectedValueOnce(new Error('stream down'));
      await lead();
      await flush(LICENSE_SERVER_TIMING.initialReconnectMs / 2 - 1);
      expect(h.client.listen).toHaveBeenCalledTimes(1);
      await flush(1);
      expect(h.client.listen).toHaveBeenCalledTimes(2);
    });
  });

  describe('event-triggered syncs', () => {
    it('start at most every 30 s: a burst of events makes one sync at the end', async () => {
      await lead();
      // The first sync and the catch-up when the stream opened.
      expect(h.client.sync).toHaveBeenCalledTimes(2);
      for (let i = 0; i < 5; i++) {
        h.emitKeysChanged();
        await flush(5_000);
      }
      expect(h.client.sync).toHaveBeenCalledTimes(2);
      await flush(LICENSE_SERVER_TIMING.minEventSyncSpacingMs);
      expect(h.client.sync).toHaveBeenCalledTimes(3);
      await flush(LICENSE_SERVER_TIMING.minEventSyncSpacingMs);
      expect(h.client.sync).toHaveBeenCalledTimes(3);
    });

    it('never hold back "Sync now"', async () => {
      const service = await lead();
      h.emitKeysChanged();
      await service.syncNow();
      expect(h.client.sync).toHaveBeenCalledTimes(3);
    });
  });

  describe('a refused key list', () => {
    it.each([
      ['bad-signature', 'invalid signature'],
      ['wrong-instance', 'another instance'],
      ['not-newer', 'not newer'],
      ['invalid', 'malformed'],
    ])('(%s) is shown as an error, while the contact still counts', async (reason, text) => {
      h.client.sync.mockResolvedValue({ changed: true, keyList: 'token' });
      h.managedKeys.applyKeyList.mockResolvedValue({ applied: false, reason });
      const service = await lead();
      const status = await service.getStatus();
      expect(status).toMatchObject({ connection: 'connected-live', lastErrorCode: 'rejected-list', keyListVersion: 0 });
      expect(status.lastError).toContain(text);
      expect(status.lastSyncAt).not.toBeNull();
      expect(status.lastErrorAt).toBe(status.lastSyncAt);
      // The stream started: a refused list is no reason to back off.
      expect(h.client.listen).toHaveBeenCalledTimes(1);
    });

    it('is cleared by the next sync that has nothing to refuse', async () => {
      h.client.sync.mockResolvedValueOnce({ changed: true, keyList: 'token' });
      h.managedKeys.applyKeyList.mockResolvedValueOnce({ applied: false, reason: 'not-newer' });
      const service = await lead();
      await service.syncNow();
      await expect(service.getStatus()).resolves.toMatchObject({ lastError: null, lastErrorCode: null });
    });
  });

  it('a "Sync now" that works ends the startup backoff: the stream and the hourly sync start at once', async () => {
    h.client.register.mockRejectedValueOnce(new Error('down'));
    const service = await lead();
    expect(h.client.listen).not.toHaveBeenCalled();
    await service.syncNow();
    await flush();
    expect(h.client.listen).toHaveBeenCalledTimes(1);
    const syncs = h.client.sync.mock.calls.length;
    // No extra sync when the backoff would have ended.
    await flush(LICENSE_SERVER_TIMING.initialRetryMs);
    expect(h.client.sync).toHaveBeenCalledTimes(syncs);
    await flush(LICENSE_SERVER_TIMING.syncIntervalMs);
    expect(h.client.sync).toHaveBeenCalledTimes(syncs + 1);
  });

  describe('a node that loses the lock while a cycle runs', () => {
    it('does not apply the list it fetched, nor write the state', async () => {
      let answer: (value: unknown) => void = () => undefined;
      h.client.sync.mockImplementationOnce(() => new Promise((resolve) => (answer = resolve)));
      await lead();
      const stateBefore = h.store.values.get('app.license_server_state');
      h.fakeLock.drop();
      answer({ changed: true, keyList: 'token' });
      await flush();
      expect(h.managedKeys.applyKeyList).not.toHaveBeenCalled();
      expect(h.managed.state).toBeNull();
      expect(h.store.values.get('app.license_server_state')).toBe(stateBefore);
      expect(h.client.listen).not.toHaveBeenCalled();
    });

    it('stores nothing when the lock goes while the list is checked', async () => {
      h.client.sync.mockResolvedValue({ changed: true, keyList: 'token' });
      h.managedKeys.applyKeyList.mockImplementationOnce(async (_token, _instanceId, mayApply) => {
        h.fakeLock.drop();
        return mayApply()
          ? { applied: true, added: 0, removed: 0, version: 4 }
          : { applied: false, reason: 'superseded' };
      });
      const service = await lead();
      expect(h.managed.state).toBeNull();
      await expect(service.getStatus()).resolves.toMatchObject({ lastSyncAt: null, lastError: null });
    });

    it('does not keep the registration it was given, so the new leader is the only one that registers', async () => {
      let answer: (value: { instanceId: string; instanceSecret: string }) => void = () => undefined;
      h.client.register.mockImplementationOnce(() => new Promise((resolve) => (answer = resolve)));
      await lead();
      h.fakeLock.drop();
      answer({ instanceId: 'stale', instanceSecret: 'stale-secret-secret' });
      await flush();
      expect(await h.state().getCredentials()).toBeNull();
      expect(h.client.sync).not.toHaveBeenCalled();
    });

    it('opens no stream and syncs no more on events of its old stream', async () => {
      await lead();
      const syncs = h.client.sync.mock.calls.length;
      await flush(LICENSE_SERVER_TIMING.minEventSyncSpacingMs);
      h.fakeLock.drop();
      h.emitKeysChanged();
      // Until it tries for the lock again.
      await flush(LICENSE_SERVER_TIMING.electionMs - 1);
      expect(h.client.sync).toHaveBeenCalledTimes(syncs);
      expect(h.client.listen).toHaveBeenCalledTimes(1);
    });

    it('opens no stream when the lock goes while the credentials are read', async () => {
      const service = h.create();
      const state = (service as unknown as { state: { getCredentials: () => Promise<unknown> } }).state;
      const read = state.getCredentials.bind(state);
      let reads = 0;
      jest.spyOn(state, 'getCredentials').mockImplementation(async () => {
        const credentials = await read();
        // The read of the stream loop: the cycle read them first.
        if (++reads === 2) h.fakeLock.drop();
        return credentials;
      });
      await lead(service);
      expect(h.client.listen).not.toHaveBeenCalled();
    });
  });

  describe('a changed application URL', () => {
    it('makes the leader sync at once with the new URL', async () => {
      const service = await lead();
      await flush(LICENSE_SERVER_TIMING.minEventSyncSpacingMs);
      const syncs = h.client.sync.mock.calls.length;
      h.appUrl.value = 'https://moved.example';
      service.onAppUrlChanged();
      await flush();
      expect(h.client.sync).toHaveBeenCalledTimes(syncs + 1);
      expect(h.client.sync.mock.calls.at(-1)?.[2]).toMatchObject({ url: 'https://moved.example' });
    });

    it('is handed to the leader by another node, and ignored while the license server is off', async () => {
      await setLeader(h, 'leader-node');
      const { cluster, request } = fakeCluster();
      h.create({}, cluster).onAppUrlChanged();
      await flush();
      expect(request).toHaveBeenCalledWith('leader-node', 'license-server.sync-now', {}, expect.any(Number));

      const off = fakeCluster();
      h.create({ LICENSE_SERVER_ENABLED: false }, off.cluster).onAppUrlChanged();
      await flush();
      expect(off.request).not.toHaveBeenCalled();
    });

    it('is ignored quietly when no node can take it', async () => {
      h.create().onAppUrlChanged();
      await flush();
      expect(h.client.sync).not.toHaveBeenCalled();
    });
  });

  it.each([null, ''])('reports an application URL of %j as null', async (url) => {
    h.appUrl.value = url;
    await lead();
    expect(h.client.register.mock.calls[0][1]).toMatchObject({ url: null });
    expect(h.client.sync.mock.calls[0][2]).toMatchObject({ url: null });
  });

  it('with TELEMETRY_ENABLED=false still registers, syncs and holds the stream, but sends no telemetry', async () => {
    const env = { TELEMETRY_ENABLED: false };
    const reporter = new TelemetryReporter(h.config(env), h.client as never, { build: jest.fn() } as never, h.state());
    const service = await lead(h.create(env, undefined, { telemetry: reporter }));
    await flush(LICENSE_SERVER_TIMING.syncIntervalMs);
    expect(h.client.register).toHaveBeenCalledTimes(1);
    expect(h.client.sync.mock.calls.length).toBeGreaterThanOrEqual(2);
    expect(h.client.listen).toHaveBeenCalledTimes(1);
    expect(h.client.telemetry).not.toHaveBeenCalled();
    await expect(service.getStatus()).resolves.toMatchObject({ enabled: true, telemetryEnabled: false });
  });

  it.each([
    [new LicenseServerError('timeout', 'The license server did not answer within 15 seconds'), 'timeout'],
    [new LicenseServerError('unreachable', 'Could not reach the license server (ENOTFOUND)'), 'unreachable'],
    [
      new LicenseServerError('bad-answer', 'The license server sent an answer this version does not understand'),
      'bad-answer',
    ],
  ])('reports the code of a failed contact (%s)', async (error, code) => {
    h.client.register.mockRejectedValueOnce(error);
    const service = await lead();
    await expect(service.getStatus()).resolves.toMatchObject({
      connection: 'unreachable',
      lastError: error.message,
      lastErrorCode: code,
    });
  });
});
