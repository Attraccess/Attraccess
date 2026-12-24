import { createHash } from 'node:crypto';
import { ConflictException } from '@nestjs/common';

import type { PluginContext } from '@attraccess/plugins-backend-sdk';

import { WagoService } from '../../controllers/service';
import { announceController, sessionRow } from '../../rows.test-utils';
import { WagoDeviceOperations } from '../../runtime/device-operations';
import type { WagoManagedRuntimeService } from '../../runtime/managed/service';
import { spyOnWagoStorage } from '../../storage-spy.test-utils';
import { createWagoTestStorage } from '../../storage/testing';
import { verifier } from '../harness.test-utils';
import { WagoCommissioningService } from '../service';

const RETRY = 30_000;
const LEASE_KEY = 'SHA256:fixture';
const ANNOUNCED = { id: 4, hardwareId: 'cc100-test', mqttServerId: 2, enrollmentId: 7 };
const RETRIED = 'Claim interrupted; it will be retried automatically';
const WARNING = 'Could not automatically claim commissioned WAGO controller cc100-test; it will be retried.';

/** The real claim service under the commissioning service, over in-memory storage with real device leases. */
async function harness(session: Record<string, unknown> = {}) {
  const storage = createWagoTestStorage();
  const spy = spyOnWagoStorage(storage);
  await storage.tables.commissioningSessions.insert(
    sessionRow({
      id: 1,
      hardwareId: 'cc100-test',
      mqttServerId: 2,
      enrollmentId: 7,
      controllerName: 'Test',
      pairingCode: 'encrypted:v1:opaque',
      initiatingPrincipal: JSON.stringify({ userId: 1, authenticationMethod: 'session' }),
      state: 'awaiting_discovery',
      ...session,
    }),
  );
  await announceController(storage.tables, {
    ...ANNOUNCED,
    pairingCodeHash: createHash('sha256').update(verifier).digest('hex'),
  });
  const provider = {
    availableProviders: jest.fn().mockResolvedValue([{ providerId: 'mock' }]),
    provision: jest.fn().mockResolvedValue({ username: 'wago-controller-cc100-test', password: 'synthetic-secret' }),
    revoke: jest.fn().mockResolvedValue(undefined),
  };
  const mqtt = {
    publish: jest.fn().mockResolvedValue(undefined),
    subscribe: jest.fn().mockResolvedValue({ unsubscribe: jest.fn() }),
  };
  const context = {
    ...spy.context,
    getMqttServerConfig: jest.fn().mockResolvedValue({}),
    getMqttCredentialProvisioning: () => provider,
    mqtt,
    secrets: { encrypt: jest.fn(() => 'ciphertext'), decrypt: jest.fn(() => verifier) },
    logger: { warn: jest.fn(), error: jest.fn() },
    audit: { record: jest.fn().mockResolvedValue({ status: 'recorded' }) },
  };
  const managedRuntime = {
    registerRootProbe: jest.fn(),
    registerRootExecutor: jest.fn(),
    registerPreparationAcceptance: jest.fn(),
    registerRetirementProbe: jest.fn(),
    assertNetworkSettled: jest.fn(async () => undefined),
    hasAccess: jest.fn(async () => false),
    bind: jest.fn(async () => undefined),
  };
  /** A server process of its own: only the storage and the broker are shared. */
  const start = () => {
    const wago = new WagoService(context as unknown as PluginContext);
    Object.assign(wago, {
      storage: storage.tables,
      controllers: storage.tables.controllers,
      enrollments: storage.tables.enrollments,
      drafts: storage.tables.configurationDrafts,
      revisions: storage.tables.configurationRevisions,
      settings: storage.tables.settings,
    });
    jest
      .spyOn(wago, 'getSettings')
      .mockResolvedValue({ operationalPrefix: 'attraccess/wago', defaultMqttServerId: 2 } as never);
    const claim = jest.spyOn(wago, 'claim');
    const service = new WagoCommissioningService(
      context as unknown as PluginContext,
      wago,
      undefined,
      undefined,
      managedRuntime as unknown as WagoManagedRuntimeService,
    );
    service['sessions'] = spy.spied.commissioningSessions as never;
    return { service, wago, claim };
  };
  const { service, wago, claim } = start();
  const leases = new WagoDeviceOperations(storage.tables.deviceOperations);
  return {
    service,
    wago,
    claim,
    start,
    provider,
    mqtt,
    context,
    managedRuntime,
    storage,
    spied: spy.spied,
    session: () => storage.tables.commissioningSessions.get(1),
    controller: () => storage.tables.controllers.get(4),
    hold: () => leases.acquire(LEASE_KEY, 'other', Date.now(), Date.now() + 31 * 60_000),
    release: () => leases.release(LEASE_KEY, 'other'),
    announce: () => service.claimDiscovered(ANNOUNCED),
    pass: (times = 1) => jest.advanceTimersByTimeAsync(times * RETRY),
  };
}

describe('WAGO automatic claim retries', () => {
  beforeEach(() => jest.useFakeTimers({ now: Date.parse('2026-01-01T00:00:00.000Z') }));
  afterEach(() => jest.useRealTimers());

  it.each(['database lease', 'operation of this process', 'unfinished network change'])(
    'claims a controller announced during a %s once it is free, without a warning or a write',
    async (busy) => {
      const h = await harness();
      let free: () => unknown;
      if (busy === 'database lease') {
        await h.hold();
        free = () => h.release();
      } else if (busy === 'operation of this process') {
        let finish!: () => void;
        const operation = h.service['withControllerLock'](1, () => new Promise<void>((resolve) => (finish = resolve)));
        await jest.advanceTimersByTimeAsync(0);
        free = () => {
          finish();
          return operation;
        };
      } else {
        h.managedRuntime.assertNetworkSettled.mockRejectedValue(new ConflictException('pending change'));
        free = () => h.managedRuntime.assertNetworkSettled.mockResolvedValue(undefined);
      }

      await h.announce();
      await h.pass(3);
      expect(h.claim).not.toHaveBeenCalled();
      expect(h.spied.commissioningSessions.update).not.toHaveBeenCalled();
      expect(h.context.audit.record).not.toHaveBeenCalled();

      await free();
      await h.pass();
      expect((await h.session())?.state).toBe('awaiting_verification');
      expect(h.claim).toHaveBeenCalledTimes(1);
      expect(h.context.logger.warn).not.toHaveBeenCalled();
      expect(jest.getTimerCount()).toBe(0);
    },
  );

  it('tries a busy controller again at once when it announces itself again', async () => {
    const h = await harness();
    await h.hold();
    await h.announce();
    await h.release();
    await h.announce();
    expect(h.claim).toHaveBeenCalledTimes(1);
    expect(jest.getTimerCount()).toBe(0);
  });

  it('repeats a claim the broker failed, warns once and ignores announcements meanwhile', async () => {
    const h = await harness();
    h.mqtt.publish.mockRejectedValue(new Error('unlabelled-secret'));
    await h.announce();
    expect(await h.session()).toMatchObject({
      state: 'awaiting_discovery',
      failureReason: 'Automatic claim failed.',
      progressStep: RETRIED,
    });
    await h.announce();
    await h.announce();
    expect(h.claim).toHaveBeenCalledTimes(1);
    await h.pass(2);
    expect(h.claim).toHaveBeenCalledTimes(3);
    expect(h.context.logger.warn.mock.calls).toEqual([[WARNING]]);

    h.mqtt.publish.mockResolvedValue(undefined);
    await h.pass();
    expect(await h.session()).toMatchObject({ state: 'awaiting_verification', failureReason: null });
    expect(jest.getTimerCount()).toBe(0);
  });

  it('retries after a restart that interrupted the claim, until the broker works', async () => {
    const h = await harness({ state: 'awaiting_claim' });
    h.provider.provision.mockRejectedValueOnce(new Error('unlabelled-secret'));
    await h.service.onApplicationBootstrap();
    await jest.advanceTimersByTimeAsync(0);
    expect(await h.session()).toMatchObject({ state: 'awaiting_discovery', progressStep: RETRIED });
    await h.pass();
    expect((await h.session())?.state).toBe('awaiting_verification');
  });

  it.each([
    ['before the credential was sent claims by itself', 'provision', 'awaiting_verification', 1],
    ['after the credential was sent asks for recovery', 'publish', 'claim_interrupted', 0],
  ] as const)('a crash during a claim %s, long before the enrollment expires', async (_case, step, state, claims) => {
    const h = await harness();
    const call = step === 'provision' ? h.provider.provision : h.mqtt.publish;
    // The process dies here: nothing settles the claim or releases its lease.
    call.mockReturnValueOnce(new Promise<never>(() => undefined));
    void h.announce();
    await jest.advanceTimersByTimeAsync(0);
    expect((await h.session())?.state).toBe('awaiting_claim');

    const restarted = h.start();
    await restarted.service.onApplicationBootstrap();
    await h.pass(10);
    expect((await h.session())?.state).toBe(state);
    expect(restarted.claim).toHaveBeenCalledTimes(claims);
    expect(h.context.logger.warn).not.toHaveBeenCalled();
  });

  it('revokes the credential a failed provisioning left behind before it claims again', async () => {
    const h = await harness();
    h.provider.provision.mockRejectedValueOnce(new Error('unlabelled-secret'));
    await h.announce();
    expect(await h.controller()).toMatchObject({ trustState: 'untrusted', credentialMqttServerId: 2 });
    expect(h.provider.revoke).not.toHaveBeenCalled();

    // A revocation that fails keeps the record for the next attempt and provisions nothing.
    h.provider.revoke.mockRejectedValueOnce(new Error('unlabelled-secret'));
    await h.pass();
    expect(await h.controller()).toMatchObject({ trustState: 'untrusted', credentialMqttServerId: 2 });
    expect(h.provider.provision).toHaveBeenCalledTimes(1);

    await h.pass();
    expect(h.provider.revoke).toHaveBeenLastCalledWith(
      expect.objectContaining({ mqttServerId: 2, identity: 'wago-controller-cc100-test' }),
    );
    expect(h.provider.revoke.mock.invocationCallOrder[1]).toBeLessThan(
      h.provider.provision.mock.invocationCallOrder[1],
    );
    expect((await h.controller())?.trustState).toBe('claimed');
    expect((await h.session())?.state).toBe('awaiting_verification');
  });

  it.each([
    ['needs manual revocation', { instructions: ['Delete the user.'] }, {}],
    ['belongs to another broker', undefined, { credentialMqttServerId: 3 }],
  ])('never claims over a leftover credential that %s', async (_case, manual, patch) => {
    const h = await harness();
    await h.storage.tables.controllers.update({ id: 4 }, { credentialMqttServerId: 2, ...patch });
    h.provider.revoke.mockResolvedValue(manual);
    await h.announce();
    await h.pass();
    expect(h.provider.provision).not.toHaveBeenCalled();
    expect((await h.controller())?.trustState).toBe('untrusted');
    if (!manual) expect(h.provider.revoke).not.toHaveBeenCalled();
  });

  it('keeps refusing a leftover credential for a claim that is not automatic', async () => {
    const h = await harness();
    await h.storage.tables.controllers.update({ id: 4 }, { credentialMqttServerId: 2 });
    await expect(h.wago.claim(4, 'Test', verifier, 2)).rejects.toThrow('unfinished permanent credential');
    expect(h.provider.revoke).not.toHaveBeenCalled();
  });

  it('asks for recovery and never claims again when it fails after the credential was published', async () => {
    const h = await harness();
    h.mqtt.publish.mockResolvedValueOnce(undefined).mockRejectedValueOnce(new Error('unlabelled-secret'));
    await h.announce();
    // No retry is promised or planned, not even one that would find out later.
    expect(h.context.logger.warn).not.toHaveBeenCalled();
    expect(jest.getTimerCount()).toBe(0);
    await h.announce();
    await h.pass(3);
    expect(await h.session()).toMatchObject({
      state: 'claim_interrupted',
      progressStep: 'Claim interrupted; recovery required',
    });
    expect(h.claim).toHaveBeenCalledTimes(1);
    expect(h.provider.revoke).not.toHaveBeenCalled();
    expect(jest.getTimerCount()).toBe(0);
  });

  it.each([
    ['repeats it', false, 'awaiting_verification', 2],
    ['asks for recovery once the credential was published', true, 'claim_interrupted', 1],
  ])('settles a failed claim whose outcome could not be saved: %s', async (_case, published, state, claims) => {
    const h = await harness();
    if (published) h.mqtt.publish.mockResolvedValueOnce(undefined);
    h.mqtt.publish.mockImplementationOnce(async () => {
      h.spied.commissioningSessions.update.mockRejectedValueOnce(new Error('unlabelled-secret'));
      throw new Error('unlabelled-secret');
    });
    await h.announce();
    expect((await h.session())?.state).toBe('awaiting_claim');
    await h.pass();
    expect((await h.session())?.state).toBe(state);
    expect(h.claim).toHaveBeenCalledTimes(claims);
    expect(h.context.logger.warn.mock.calls).toEqual([[WARNING]]);
    expect(jest.getTimerCount()).toBe(0);
  });

  it('settles a claim whose outcome could not be saved also after its credential expired', async () => {
    const h = await harness({ state: 'awaiting_claim' });
    await h.storage.tables.enrollments.update({ id: 7 }, { expiresAt: '2025-12-31T00:00:00.000Z' });
    await h.announce();
    expect(await h.session()).toMatchObject({ state: 'awaiting_discovery', progressStep: RETRIED });
    expect(h.claim).not.toHaveBeenCalled();
    expect(jest.getTimerCount()).toBe(0);
  });

  it('leaves the session alone while a manual claim of the controller runs', async () => {
    const h = await harness();
    let finish!: () => void;
    h.mqtt.publish.mockReturnValueOnce(new Promise<void>((resolve) => (finish = resolve)));
    const manual = h.wago.claim(4, 'Manual', verifier, 2);
    await jest.advanceTimersByTimeAsync(0);
    await h.announce();
    expect(h.spied.commissioningSessions.update).not.toHaveBeenCalled();
    finish();
    await manual;
    await h.pass();
    expect((await h.session())?.state).toBe('awaiting_discovery');
    expect(h.claim).toHaveBeenCalledTimes(1);
    expect(h.context.logger.warn).not.toHaveBeenCalled();
    expect(jest.getTimerCount()).toBe(0);
  });

  it('counts a manual claim that is still provisioning as busy', async () => {
    const h = await harness();
    let provisioned!: (credential: object) => void;
    h.provider.provision.mockReturnValueOnce(new Promise((resolve) => (provisioned = resolve)));
    const manual = h.wago.claim(4, 'Manual', verifier, 2);
    await jest.advanceTimersByTimeAsync(0);
    expect((await h.controller())?.trustState).toBe('untrusted');
    await h.announce();
    expect(h.spied.commissioningSessions.update).not.toHaveBeenCalled();
    provisioned({ username: 'wago-controller-cc100-test', password: 'synthetic-secret' });
    await manual;
    await h.pass();
    expect((await h.session())?.state).toBe('awaiting_discovery');
    expect(h.claim).toHaveBeenCalledTimes(1);
    expect(h.context.logger.warn).not.toHaveBeenCalled();
  });

  it('does not ask for recovery when a manual claim wins while the automatic one starts', async () => {
    const h = await harness({ progressStep: 'Waiting for controller connection' });
    let provisioned!: (credential: object) => void;
    h.provider.provision.mockReturnValueOnce(new Promise((resolve) => (provisioned = resolve)));
    let manual!: Promise<unknown>;
    h.managedRuntime.bind.mockImplementationOnce(async () => {
      manual = h.wago.claim(4, 'Manual', verifier, 2);
    });
    await h.announce();
    expect(await h.session()).toMatchObject({
      state: 'awaiting_discovery',
      progressStep: 'Waiting for controller connection',
      failureReason: null,
    });
    provisioned({ username: 'wago-controller-cc100-test', password: 'synthetic-secret' });
    await manual;
    await h.pass();
    expect((await h.session())?.state).toBe('awaiting_discovery');
    expect(await h.controller()).toMatchObject({ trustState: 'claimed', name: 'Manual' });
    expect(h.context.logger.warn).not.toHaveBeenCalled();
  });

  it('warns once per episode, also when the MQTT listener is down and the controller is busy in between', async () => {
    const h = await harness();
    h.mqtt.subscribe.mockRejectedValue(new Error('listener down'));
    await h.announce();
    await h.pass(2);
    await h.hold();
    await h.pass(2);
    await h.release();
    await h.pass(2);
    expect(h.claim.mock.calls.length).toBeGreaterThan(3);
    expect(h.context.logger.warn.mock.calls).toEqual([[WARNING]]);
    expect(jest.getTimerCount()).toBe(1);
  });

  it('finishes a claim although refreshing the subscriptions hangs on another broker', async () => {
    const h = await harness();
    h.wago['subscriptionRebuild'] = new Promise(() => undefined);
    await h.announce();
    expect((await h.session())?.state).toBe('awaiting_verification');
    expect(await h.storage.tables.deviceOperations.count({ owner: { isNull: false } })).toBe(0);
  });

  it('keeps the setup history when a claim fails for the whole enrollment', async () => {
    const history = ['host_key_scanned', 'host_key_confirmed_trusted_inventory'].map((event) => ({ at: '', event }));
    const h = await harness({ auditLog: JSON.stringify(history) });
    h.mqtt.publish.mockRejectedValue(new Error('unavailable'));
    await h.announce();
    await h.pass(28);
    expect(h.claim.mock.calls.length).toBeGreaterThan(25);
    const events = JSON.parse((await h.session())?.auditLog ?? '[]').map(({ event }: { event: string }) => event);
    expect(events).toEqual([
      'host_key_scanned',
      'host_key_confirmed_trusted_inventory',
      'automatic_claim_started',
      'automatic_claim_failed',
    ]);
  });

  it('never revokes the credential of a claim that another instance finished meanwhile', async () => {
    const h = await harness();
    await h.storage.tables.controllers.update({ id: 4 }, { credentialMqttServerId: 2, credentialEpoch: 'left' });
    h.context.getMqttServerConfig.mockImplementationOnce(async () => {
      await h.storage.tables.controllers.update({ id: 4 }, { trustState: 'claimed', credentialEpoch: 'other' });
      return {};
    });
    await h.announce();
    expect(h.provider.revoke).not.toHaveBeenCalled();
    expect(await h.controller()).toMatchObject({ trustState: 'claimed', credentialEpoch: 'other' });
  });

  it('stops when only the controller moved on to another enrollment', async () => {
    const h = await harness();
    await h.hold();
    await h.announce();
    await h.storage.tables.controllers.update({ id: 4 }, { enrollmentId: 8 });
    await h.release();
    await h.pass();
    expect(h.claim).not.toHaveBeenCalled();
    expect(jest.getTimerCount()).toBe(0);
  });

  it.each([
    ['expired', { expiresAt: '2026-01-01T00:00:10.000Z' }],
    ['revoked', { revokedAt: '2026-01-01T00:00:10.000Z' }],
    ['consumed', { consumedAt: '2026-01-01T00:00:10.000Z' }],
  ])('stops silently once the setup credential is %s, also while busy', async (_case, patch) => {
    const h = await harness();
    await h.hold();
    await h.announce();
    await h.storage.tables.enrollments.update({ id: 7 }, patch);
    await h.pass();
    expect(jest.getTimerCount()).toBe(0);
    await h.release();
    await h.announce();
    expect(h.claim).not.toHaveBeenCalled();
    expect(h.context.logger.warn).not.toHaveBeenCalled();
  });

  it('claims only the new enrollment after the setup was started again', async () => {
    const h = await harness();
    h.mqtt.publish.mockRejectedValueOnce(new Error('unavailable'));
    await h.announce();
    await h.storage.tables.enrollments.insert({
      ...(await h.storage.tables.enrollments.get(7)),
      id: 8,
      secretHash: 'secret-8',
      identity: 'wago-enrollment-8',
    });
    await h.storage.tables.commissioningSessions.update({ id: 1 }, { enrollmentId: 8 });
    await h.storage.tables.controllers.update({ id: 4 }, { enrollmentId: 8 });
    await h.pass(3);
    expect(h.claim).toHaveBeenCalledTimes(1);
    expect(jest.getTimerCount()).toBe(0);
    await h.service.claimDiscovered({ ...ANNOUNCED, enrollmentId: 8 });
    expect((await h.session())?.state).toBe('awaiting_verification');
  });

  it.each(['the session is removed', 'the controller is removed'])('stops silently when %s', async (gone) => {
    const h = await harness();
    await h.hold();
    await h.announce();
    if (gone === 'the session is removed') await h.storage.tables.commissioningSessions.delete({ id: 1 });
    else await h.storage.tables.controllers.delete({ id: 4 });
    await h.pass();
    expect(h.claim).not.toHaveBeenCalled();
    expect(jest.getTimerCount()).toBe(0);
  });

  it('claims once when announcements arrive while a claim runs', async () => {
    const h = await harness();
    let finish!: () => void;
    h.mqtt.publish.mockReturnValueOnce(new Promise<void>((resolve) => (finish = resolve)));
    const first = h.announce();
    await jest.advanceTimersByTimeAsync(0);
    await Promise.all([h.announce(), h.announce()]);
    finish();
    await first;
    await h.pass(3);
    expect(h.claim).toHaveBeenCalledTimes(1);
    expect(jest.getTimerCount()).toBe(0);
  });

  it('waits at shutdown for a running claim and plans no retry when it fails', async () => {
    const h = await harness();
    let fail!: (error: Error) => void;
    h.mqtt.publish.mockReturnValueOnce(new Promise<never>((_resolve, reject) => (fail = reject)));
    void h.announce();
    await jest.advanceTimersByTimeAsync(0);
    const destroyed = jest.fn();
    const destroying = h.service.onModuleDestroy().then(destroyed);
    await jest.advanceTimersByTimeAsync(0);
    expect(destroyed).not.toHaveBeenCalled();
    fail(new Error('unavailable'));
    await destroying;
    expect(jest.getTimerCount()).toBe(0);
  });

  it('leaves no timer and claims nothing after the module is destroyed', async () => {
    const h = await harness();
    await h.hold();
    await h.announce();
    await h.service.onModuleDestroy();
    expect(jest.getTimerCount()).toBe(0);
    await h.release();
    await h.announce();
    await h.pass(3);
    expect(h.claim).not.toHaveBeenCalled();
  });
});
