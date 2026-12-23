import type { PluginContext } from '@attraccess/plugins-backend-sdk';
import { ConflictException } from '@nestjs/common';

import type { WagoService } from '../../controllers/service';
import { announceController, sessionRow } from '../../rows.test-utils';
import { WagoDeviceOperations } from '../../runtime/device-operations';
import type { WagoManagedRuntimeService } from '../../runtime/managed/service';
import { spyOnWagoStorage } from '../../storage-spy.test-utils';
import { createWagoTestStorage } from '../../storage/testing';
import { verifier } from '../harness.test-utils';
import { WagoCommissioningService } from '../service';

const INCOMPLETE = 'WAGO commissioning recovery is incomplete for some sessions; it will be retried.';
const RETRY = 30_000;
const LEASE = 31 * 60_000;
const BUSY_KEY = 'SHA256:busy';
const FREE_KEY = 'SHA256:free';

/** A service with real device leases over in-memory storage. */
async function harness(...sessions: Record<string, unknown>[]) {
  const storage = createWagoTestStorage();
  const spy = spyOnWagoStorage(storage);
  // Storage takes time, so what recovery saves is newer than its start.
  for (const name of ['find', 'update'] as const) {
    const method = spy.spied.commissioningSessions[name] as jest.Mock;
    const real = method.getMockImplementation();
    method.mockImplementation(async (...args: unknown[]) => {
      jest.setSystemTime(Date.now() + 1);
      return real?.(...args);
    });
  }
  for (const session of sessions)
    await storage.tables.commissioningSessions.insert(
      sessionRow({
        mqttServerId: 2,
        hostKeyFingerprint: BUSY_KEY,
        controllerName: 'Test',
        pairingCode: 'encrypted:v1:opaque',
        initiatingPrincipal: JSON.stringify({ userId: 1, authenticationMethod: 'session' }),
        ...session,
      }),
    );
  const wago = {
    registerCommissioningDiscoveryHandler: jest.fn(),
    revokeEnrollmentById: jest.fn().mockResolvedValue(undefined),
    claim: jest.fn().mockResolvedValue(undefined),
    isClaimLocked: jest.fn(() => false),
  };
  const context = {
    ...spy.context,
    secrets: { encrypt: jest.fn(() => 'ciphertext'), decrypt: jest.fn(() => verifier) },
    logger: { warn: jest.fn(), error: jest.fn() },
    audit: { record: jest.fn().mockResolvedValue({ status: 'recorded' }) },
  };
  const managedRuntime = {
    registerRootProbe: jest.fn(),
    registerRootExecutor: jest.fn(),
    registerPreparationAcceptance: jest.fn(),
    registerRetirementProbe: jest.fn(),
    assertNetworkSettled: jest.fn(async (_id: number | null, _fingerprint?: string) => undefined),
    hasAccess: jest.fn(async () => false),
    bind: jest.fn(async () => undefined),
  };
  const service = new WagoCommissioningService(
    context as unknown as PluginContext,
    wago as unknown as WagoService,
    undefined,
    undefined,
    managedRuntime as unknown as WagoManagedRuntimeService,
  );
  const leases = new WagoDeviceOperations(storage.tables.deviceOperations);
  return {
    service,
    storage,
    spied: spy.spied,
    wago,
    context,
    managedRuntime,
    stored: (id: number) => storage.tables.commissioningSessions.get(id),
    hold: (key = BUSY_KEY) => leases.acquire(key, 'other', Date.now(), Date.now() + LEASE),
    release: (key = BUSY_KEY) => leases.release(key, 'other'),
    /** Lets one write of a session row fail: the first is number 1. */
    failWrite(number: number) {
      const real = spy.spied.commissioningSessions.update.getMockImplementation() as never as () => Promise<never>;
      for (let write = 1; write < number; write++) spy.spied.commissioningSessions.update.mockImplementationOnce(real);
      spy.spied.commissioningSessions.update.mockRejectedValueOnce(new Error('unlabelled-secret'));
    },
    /** Saved announcement of the controller a session in `awaiting_discovery` waits for. */
    announce: (id: number, hardwareId: string, enrollmentId: number) =>
      announceController(storage.tables, { id, hardwareId, mqttServerId: 2, enrollmentId }),
    async boot() {
      await service.onApplicationBootstrap();
      await jest.advanceTimersByTimeAsync(0);
    },
  };
}

const completed = { id: 2, hardwareId: 'cc100-busy', state: 'completed', pairingCode: null };
const superseded = { id: 1, hardwareId: 'cc100-busy', state: 'awaiting_delivery' };
const interrupted = { id: 1, hardwareId: 'cc100-busy', state: 'delivering', enrollmentId: 7 };
const waiting = {
  id: 3,
  hardwareId: 'cc100-free',
  hostKeyFingerprint: FREE_KEY,
  state: 'awaiting_discovery',
  enrollmentId: 9,
};

describe('WAGO commissioning startup recovery', () => {
  beforeEach(() => jest.useFakeTimers());
  afterEach(() => jest.useRealTimers());

  it('enables claiming while a background operation holds the lease of a completed session', async () => {
    const h = await harness(completed);
    await h.hold();
    await h.boot();
    expect(h.wago.registerCommissioningDiscoveryHandler).toHaveBeenCalledTimes(1);
    expect(h.context.logger.warn.mock.calls).toEqual([]);
    expect(jest.getTimerCount()).toBe(0);
  });

  it('claims other controllers meanwhile and retires superseded sessions once the lease is released', async () => {
    const h = await harness(completed, superseded, waiting);
    await h.announce(4, 'cc100-free', 9);
    await h.hold();
    await h.boot();
    expect(h.wago.claim).toHaveBeenCalledWith(4, 'Test', verifier, 2, expect.any(Function), undefined, {
      replaceUndelivered: true,
    });
    await jest.advanceTimersByTimeAsync(3 * RETRY);
    expect((await h.stored(1))?.state).toBe('awaiting_delivery');
    await h.release();
    await jest.advanceTimersByTimeAsync(RETRY);
    expect((await h.stored(1))?.state).toBe('revoked');
    expect(h.context.logger.warn.mock.calls).toEqual([]);
    expect(jest.getTimerCount()).toBe(0);
  });

  it('retires the older setup of a controller and keeps a newer one with its enrollment', async () => {
    const h = await harness(
      { ...superseded, enrollmentId: 6 },
      completed,
      { ...superseded, id: 3, enrollmentId: 7 },
      { ...completed, id: 4 },
      { ...superseded, id: 5, enrollmentId: 8 },
    );
    await h.boot();
    expect((await h.stored(1))?.state).toBe('revoked');
    expect((await h.stored(3))?.state).toBe('revoked');
    expect(await h.stored(5)).toMatchObject({ state: 'awaiting_delivery', enrollmentId: 8 });
    expect(h.wago.revokeEnrollmentById).not.toHaveBeenCalledWith(8, expect.anything());
    expect(jest.getTimerCount()).toBe(0);
  });

  it('takes no lease when only newer setups exist', async () => {
    const h = await harness(completed, { ...superseded, id: 3, hostKeyFingerprint: FREE_KEY });
    await h.hold();
    await h.boot();
    expect((await h.stored(3))?.state).toBe('awaiting_delivery');
    expect(jest.getTimerCount()).toBe(0);
  });

  it('recovers an interrupted delivery after the stale lease of a crash expires', async () => {
    const h = await harness({ id: 1, hardwareId: 'cc100-busy', state: 'delivering', enrollmentId: 7 }, waiting);
    await h.announce(4, 'cc100-free', 9);
    await h.hold();
    await h.boot();
    expect(h.wago.claim).toHaveBeenCalledTimes(1);
    expect((await h.stored(1))?.state).toBe('delivering');
    await jest.advanceTimersByTimeAsync(LEASE + RETRY);
    expect(await h.stored(1)).toMatchObject({ state: 'delivery_failed', enrollmentId: null });
    expect(h.context.logger.warn.mock.calls).toEqual([]);
  });

  it('claims a controller whose interrupted claim is recovered later', async () => {
    const h = await harness({ id: 1, hardwareId: 'cc100-busy', state: 'awaiting_claim', enrollmentId: 7 });
    await h.announce(4, 'cc100-busy', 7);
    await h.hold();
    await h.boot();
    await h.release();
    await jest.advanceTimersByTimeAsync(RETRY);
    expect(h.wago.claim).toHaveBeenCalledWith(4, 'Test', verifier, 2, expect.any(Function), undefined, {
      replaceUndelivered: true,
    });
    expect((await h.stored(1))?.state).toBe('awaiting_verification');
  });

  it('waits silently for an unfinished network change', async () => {
    const h = await harness(completed, superseded, waiting);
    await h.announce(4, 'cc100-free', 9);
    let pending = true;
    h.managedRuntime.assertNetworkSettled.mockImplementation(async (_id, fingerprint) => {
      if (pending && fingerprint === BUSY_KEY) throw new ConflictException('pending change');
    });
    await h.boot();
    expect(h.wago.claim).toHaveBeenCalledTimes(1);
    await jest.advanceTimersByTimeAsync(RETRY);
    expect((await h.stored(1))?.state).toBe('awaiting_delivery');
    pending = false;
    await jest.advanceTimersByTimeAsync(RETRY);
    expect((await h.stored(1))?.state).toBe('revoked');
    expect(h.context.logger.warn.mock.calls).toEqual([]);
  });

  it('replays past a busy controller and claims it once it is free', async () => {
    const h = await harness({ id: 1, hardwareId: 'cc100-busy', state: 'awaiting_discovery', enrollmentId: 7 }, waiting);
    await h.announce(4, 'cc100-busy', 7);
    await h.announce(5, 'cc100-free', 9);
    await h.hold();
    await h.boot();
    expect(h.wago.claim.mock.calls.map(([id]) => id)).toEqual([5]);
    await h.release();
    await jest.advanceTimersByTimeAsync(RETRY);
    expect(h.wago.claim.mock.calls.map(([id]) => id)).toEqual([5, 4]);
    expect(h.context.logger.warn.mock.calls).toEqual([]);
    expect(jest.getTimerCount()).toBe(0);
  });

  it('retries a failed revocation, warns once and never overlaps passes', async () => {
    const h = await harness({ id: 1, hardwareId: 'cc100-busy', state: 'delivering', enrollmentId: 7 });
    h.wago.revokeEnrollmentById.mockRejectedValue(new Error('unlabelled-secret'));
    await h.boot();
    expect(h.wago.registerCommissioningDiscoveryHandler).toHaveBeenCalledTimes(1);
    await jest.advanceTimersByTimeAsync(3 * RETRY);
    expect(h.wago.revokeEnrollmentById).toHaveBeenCalledTimes(4);
    expect(await h.stored(1)).toMatchObject({ state: 'delivery_failed', enrollmentId: 7 });
    expect(h.context.logger.warn.mock.calls).toEqual([[INCOMPLETE]]);

    let finish!: () => void;
    h.wago.revokeEnrollmentById.mockReturnValue(new Promise<void>((resolve) => (finish = resolve)));
    await jest.advanceTimersByTimeAsync(10 * RETRY);
    expect(h.wago.revokeEnrollmentById).toHaveBeenCalledTimes(5);
    finish();
    await jest.advanceTimersByTimeAsync(0);
    expect((await h.stored(1))?.enrollmentId).toBeNull();
    expect(jest.getTimerCount()).toBe(0);
  });

  it('retries the whole startup until storage works, then replays saved discoveries', async () => {
    const h = await harness(waiting);
    await h.announce(4, 'cc100-free', 9);
    h.spied.commissioningSessions.find.mockRejectedValueOnce(new Error('unlabelled-secret'));
    h.spied.commissioningSessions.find.mockRejectedValueOnce(new Error('unlabelled-secret'));
    await h.boot();
    await jest.advanceTimersByTimeAsync(RETRY);
    expect(h.wago.registerCommissioningDiscoveryHandler).not.toHaveBeenCalled();
    expect(h.context.logger.warn.mock.calls).toEqual([[expect.stringContaining('disabled until a retry succeeds')]]);
    await jest.advanceTimersByTimeAsync(RETRY);
    expect(h.wago.registerCommissioningDiscoveryHandler).toHaveBeenCalledTimes(1);
    expect(h.wago.claim).toHaveBeenCalledTimes(1);
    expect(jest.getTimerCount()).toBe(0);
  });

  it('retries a replay that could not read the session table', async () => {
    const h = await harness(waiting);
    await h.announce(4, 'cc100-free', 9);
    const find = h.spied.commissioningSessions.find.getMockImplementation() as never as () => Promise<never>;
    // Recovery reads the table twice (all sessions, completed sessions) before the replay does.
    h.spied.commissioningSessions.find
      .mockImplementationOnce(find)
      .mockImplementationOnce(find)
      .mockRejectedValueOnce(new Error('unavailable'));
    await h.boot();
    expect(h.wago.claim).not.toHaveBeenCalled();
    await jest.advanceTimersByTimeAsync(RETRY);
    expect(h.wago.claim).toHaveBeenCalledTimes(1);
  });

  it('leaves work begun after startup alone', async () => {
    const h = await harness(completed, superseded, {
      id: 4,
      hardwareId: 'cc100-other',
      state: 'delivering',
      enrollmentId: 7,
    });
    await h.hold();
    await h.boot();
    jest.advanceTimersByTime(1);
    const now = new Date().toISOString();
    await h.storage.tables.commissioningSessions.update({ id: 1 }, { updatedAt: now });
    await h.storage.tables.commissioningSessions.update({ id: 4 }, { updatedAt: now });
    await h.storage.tables.commissioningSessions.insert(
      sessionRow({ id: 5, hardwareId: 'cc100-busy', createdAt: now, updatedAt: now }),
    );
    await h.release();
    await jest.advanceTimersByTimeAsync(RETRY);
    expect((await h.stored(1))?.state).toBe('awaiting_delivery');
    expect((await h.stored(4))?.state).toBe('delivering');
    expect((await h.stored(5))?.state).toBe('awaiting_delivery');
    expect(h.wago.revokeEnrollmentById).not.toHaveBeenCalled();
    expect(jest.getTimerCount()).toBe(0);
  });

  it('stops retrying when the module is destroyed', async () => {
    const h = await harness(completed, superseded);
    await h.hold();
    await h.boot();
    await h.service.onModuleDestroy();
    h.spied.commissioningSessions.get.mockClear();
    h.spied.commissioningSessions.count.mockClear();
    await h.release();
    await jest.advanceTimersByTimeAsync(10 * RETRY);
    expect(jest.getTimerCount()).toBe(0);
    expect(h.spied.commissioningSessions.get).not.toHaveBeenCalled();
    expect(h.spied.commissioningSessions.count).not.toHaveBeenCalled();
    expect((await h.stored(1))?.state).toBe('awaiting_delivery');
  });

  it('ends a running replay after the claim in flight when the module is destroyed', async () => {
    const h = await harness({ id: 1, hardwareId: 'cc100-busy', state: 'awaiting_discovery', enrollmentId: 7 }, waiting);
    await h.announce(4, 'cc100-busy', 7);
    await h.announce(5, 'cc100-free', 9);
    let finish!: () => void;
    h.wago.claim.mockReturnValueOnce(new Promise<void>((resolve) => (finish = resolve)));
    await h.boot();
    const destroyed = h.service.onModuleDestroy();
    finish();
    await destroyed;
    expect(h.wago.claim.mock.calls.map(([id]) => id)).toEqual([4]);
    expect((await h.stored(3))?.state).toBe('awaiting_discovery');
    expect(jest.getTimerCount()).toBe(0);
  });

  it('does not wait for an operation of this process that holds the controller', async () => {
    const h = await harness(waiting);
    h.service['sessions'] = h.spied.commissioningSessions as never;
    let finish!: () => void;
    const operation = h.service['withControllerLock'](3, () => new Promise<void>((resolve) => (finish = resolve)));
    await jest.advanceTimersByTimeAsync(0);
    await expect(h.service['withControllerLock'](3, async () => undefined, { wait: false })).rejects.toThrow(
      'Another controller operation is active',
    );
    finish();
    await operation;
  });

  it('starts although an operation of this process holds a controller that needs recovery', async () => {
    const h = await harness(interrupted, { ...completed, id: 5 }, { ...superseded, id: 2 });
    h.service['sessions'] = h.spied.commissioningSessions as never;
    let finish!: () => void;
    const operation = h.service['withControllerLock'](1, () => new Promise<void>((resolve) => (finish = resolve)));
    await jest.advanceTimersByTimeAsync(0);
    await h.boot();
    expect(h.wago.registerCommissioningDiscoveryHandler).toHaveBeenCalledTimes(1);
    finish();
    await operation;
    await jest.advanceTimersByTimeAsync(RETRY);
    expect((await h.stored(1))?.state).toBe('revoked');
    expect((await h.stored(2))?.state).toBe('revoked');
  });

  it.each([
    ['delivering', 'delivery_failed'],
    ['awaiting_claim', 'awaiting_discovery'],
  ])('recovers a session left %s although the clock is behind its last write', async (state, recovered) => {
    const updatedAt = new Date(Date.now() + 10 * 60_000).toISOString();
    const h = await harness({ ...interrupted, state, updatedAt });
    await h.boot();
    expect((await h.stored(1))?.state).toBe(recovered);
  });

  it.each([
    ['preparation saved, interruption not', { dockerProvisionToken: 'token', dockerProvisionState: 'starting' }],
    ['interruption saved, revocation not', {}],
  ])('finishes a recovery whose second write failed: %s', async (_case, session) => {
    const h = await harness({ ...interrupted, ...session });
    h.failWrite(2);
    await h.boot();
    expect((await h.stored(1))?.enrollmentId).toBe(7);
    await jest.advanceTimersByTimeAsync(RETRY);
    expect(await h.stored(1)).toMatchObject({ state: 'delivery_failed', enrollmentId: null });
    expect(jest.getTimerCount()).toBe(0);
  });

  it('finishes retiring a superseded session after its broker, then its storage failed', async () => {
    const h = await harness(completed, { ...superseded, enrollmentId: 7 });
    h.wago.revokeEnrollmentById.mockRejectedValueOnce(new Error('unlabelled-secret'));
    await h.boot();
    expect(await h.stored(1)).toMatchObject({ state: 'awaiting_delivery', enrollmentId: 7 });
    h.failWrite(2);
    await jest.advanceTimersByTimeAsync(RETRY);
    expect(await h.stored(1)).toMatchObject({ state: 'awaiting_delivery', enrollmentId: null });
    await jest.advanceTimersByTimeAsync(RETRY);
    expect((await h.stored(1))?.state).toBe('revoked');
    expect(h.context.logger.warn.mock.calls).toEqual([[INCOMPLETE]]);
    expect(jest.getTimerCount()).toBe(0);
  });

  it('finishes invalidating a legacy verifier once the broker is back', async () => {
    const h = await harness({ ...interrupted, state: 'awaiting_discovery', pairingCode: 'legacy-plaintext' });
    h.wago.revokeEnrollmentById.mockRejectedValueOnce(new Error('unlabelled-secret'));
    await h.boot();
    expect(await h.stored(1)).toMatchObject({ state: 'revoked', pairingCode: null, enrollmentId: 7 });
    await jest.advanceTimersByTimeAsync(RETRY);
    expect(await h.stored(1)).toMatchObject({ state: 'revoked', enrollmentId: null, failureReason: null });
  });

  it('still revokes the credential of a session that a claim attempt invalidated before the retry', async () => {
    const h = await harness({ ...interrupted, state: 'awaiting_discovery', pairingCode: 'legacy-plaintext' });
    await h.hold();
    await h.boot();
    await h.release();
    h.wago.revokeEnrollmentById.mockRejectedValueOnce(new Error('unlabelled-secret'));
    const announced = { id: 4, hardwareId: 'cc100-busy', mqttServerId: 2, enrollmentId: 7 };
    await h.announce(4, 'cc100-busy', 7);
    await h.service.claimDiscovered(announced);
    expect(h.context.logger.warn).toHaveBeenCalledTimes(1);
    expect(await h.stored(1)).toMatchObject({ state: 'revoked', pairingCode: null, enrollmentId: 7 });
    await jest.advanceTimersByTimeAsync(RETRY);
    expect((await h.stored(1))?.enrollmentId).toBeNull();
    expect(h.wago.claim).not.toHaveBeenCalled();
  });

  it.each([
    ['interrupted', [interrupted]],
    ['completed', [completed, superseded]],
  ])('forgets an %s session that was deleted before its retry', async (_case, sessions) => {
    const h = await harness(...sessions);
    await h.hold();
    await h.boot();
    await h.storage.tables.commissioningSessions.delete({ id: sessions[0].id });
    await h.release();
    await jest.advanceTimersByTimeAsync(RETRY);
    expect(h.context.logger.warn.mock.calls).toEqual([]);
    expect(jest.getTimerCount()).toBe(0);
  });

  it('retries only what still fails: one session never holds back or repeats another', async () => {
    const h = await harness(interrupted, { ...interrupted, id: 2, hostKeyFingerprint: FREE_KEY, enrollmentId: 8 });
    h.wago.revokeEnrollmentById.mockRejectedValue(new Error('unlabelled-secret'));
    await h.boot();
    h.wago.revokeEnrollmentById.mockImplementation(async (id: number) => {
      if (id === 7) throw new Error('unlabelled-secret');
    });
    await jest.advanceTimersByTimeAsync(RETRY);
    expect((await h.stored(1))?.enrollmentId).toBe(7);
    expect((await h.stored(2))?.enrollmentId).toBeNull();
  });

  it('claims each controller once when a repeated replay finds one of them busy', async () => {
    const h = await harness({ ...interrupted, state: 'awaiting_discovery' }, waiting);
    await h.announce(4, 'cc100-busy', 7);
    await h.announce(5, 'cc100-free', 9);
    h.wago.claim.mockRejectedValue(new Error('unlabelled-secret'));
    const find = h.spied.commissioningSessions.find.getMockImplementation() as never as () => Promise<never>;
    h.spied.commissioningSessions.find
      .mockImplementationOnce(find)
      .mockImplementationOnce(find)
      .mockRejectedValueOnce(new Error('unavailable'));
    await h.hold();
    await h.boot();
    // The repeated replay claims once; from then on the claim's own retry repeats it.
    await jest.advanceTimersByTimeAsync(2 * RETRY);
    expect(h.wago.claim.mock.calls.map(([id]) => id)).toEqual([5, 5]);
    await h.release();
    h.wago.claim.mockResolvedValue(undefined);
    await jest.advanceTimersByTimeAsync(RETRY);
    expect(h.wago.claim.mock.calls.map(([id]) => id).sort()).toEqual([4, 5, 5, 5]);
  });

  it('warns about a genuine failure of the network check, without its text', async () => {
    const h = await harness(completed, superseded);
    h.managedRuntime.assertNetworkSettled.mockRejectedValue(new Error('unlabelled-secret'));
    await h.boot();
    expect(h.context.logger.warn.mock.calls).toEqual([[INCOMPLETE]]);
  });

  it('does not retry a failed startup after the module is destroyed', async () => {
    const h = await harness(waiting);
    h.spied.commissioningSessions.find.mockRejectedValue(new Error('unavailable'));
    await h.boot();
    await h.service.onModuleDestroy();
    h.spied.commissioningSessions.find.mockClear();
    await jest.advanceTimersByTimeAsync(10 * RETRY);
    expect(h.spied.commissioningSessions.find).not.toHaveBeenCalled();
  });

  it('waits for the retry in hand when the module is destroyed, but not without limit', async () => {
    const h = await harness(interrupted, { ...interrupted, id: 2, hostKeyFingerprint: FREE_KEY, enrollmentId: 8 });
    h.wago.revokeEnrollmentById.mockRejectedValue(new Error('unlabelled-secret'));
    await h.boot();
    let fail!: (error: Error) => void;
    h.wago.revokeEnrollmentById.mockReturnValue(new Promise<void>((_resolve, reject) => (fail = reject)));
    await jest.advanceTimersByTimeAsync(RETRY);
    h.wago.revokeEnrollmentById.mockClear();
    const destroyed = jest.fn();
    const destroying = h.service.onModuleDestroy().then(destroyed);
    await jest.advanceTimersByTimeAsync(4_000);
    expect(destroyed).not.toHaveBeenCalled();
    await jest.advanceTimersByTimeAsync(1_000);
    await destroying;
    fail(new Error('unlabelled-secret'));
    await jest.advanceTimersByTimeAsync(10 * RETRY);
    expect(h.wago.revokeEnrollmentById).not.toHaveBeenCalled();
    expect(jest.getTimerCount()).toBe(0);
  });

  it('still revokes the credential of an interrupted delivery that an inspection saved before the retry', async () => {
    const h = await harness(interrupted);
    h.wago.revokeEnrollmentById.mockRejectedValueOnce(new Error('unlabelled-secret'));
    await h.boot();
    jest.advanceTimersByTime(1);
    await h.storage.tables.commissioningSessions.update({ id: 1 }, { updatedAt: new Date().toISOString() });
    await jest.advanceTimersByTimeAsync(RETRY);
    expect(await h.stored(1)).toMatchObject({ state: 'delivery_failed', enrollmentId: null });
  });

  it('leaves a delivery alone that began while the failed startup waited for its retry', async () => {
    const h = await harness({ ...interrupted, state: 'awaiting_delivery' });
    h.spied.commissioningSessions.find.mockRejectedValueOnce(new Error('unavailable'));
    await h.boot();
    jest.advanceTimersByTime(1);
    const live = { state: 'delivering' as const, updatedAt: new Date().toISOString() };
    await h.storage.tables.commissioningSessions.update({ id: 1 }, live);
    await jest.advanceTimersByTimeAsync(RETRY);
    expect(h.wago.registerCommissioningDiscoveryHandler).toHaveBeenCalledTimes(1);
    expect(await h.stored(1)).toMatchObject({ ...live, enrollmentId: 7 });
  });

  it('ends the first pass after the session in hand when the module is destroyed', async () => {
    const h = await harness(interrupted, { ...interrupted, id: 2, hostKeyFingerprint: FREE_KEY, enrollmentId: 8 });
    let finish!: () => void;
    h.wago.revokeEnrollmentById.mockReturnValueOnce(new Promise<void>((resolve) => (finish = resolve)));
    const booted = h.boot();
    await jest.advanceTimersByTimeAsync(0);
    const destroyed = h.service.onModuleDestroy();
    finish();
    await destroyed;
    await booted;
    expect((await h.stored(2))?.state).toBe('delivering');
    expect(h.wago.registerCommissioningDiscoveryHandler).not.toHaveBeenCalled();
  });

  it('starts no claim after a retried recovery when the module is destroyed meanwhile', async () => {
    const h = await harness({ ...interrupted, state: 'awaiting_claim' });
    await h.announce(4, 'cc100-busy', 7);
    await h.hold();
    await h.boot();
    await h.release();
    const update = h.spied.commissioningSessions.update.getMockImplementation() as never as (
      ...args: unknown[]
    ) => Promise<never>;
    let finish!: () => void;
    h.spied.commissioningSessions.update.mockImplementationOnce(async (...args: unknown[]) => {
      await new Promise<void>((resolve) => (finish = resolve));
      return update(...args);
    });
    await jest.advanceTimersByTimeAsync(RETRY);
    const destroyed = h.service.onModuleDestroy();
    finish();
    await destroyed;
    expect((await h.stored(1))?.state).toBe('awaiting_discovery');
    expect(h.wago.claim).not.toHaveBeenCalled();
  });
});
