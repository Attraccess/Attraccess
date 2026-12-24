import { ConflictException } from '@nestjs/common';
import { controllerRow } from '../rows.test-utils';
import { createWagoTestStorage, type WagoTestStorage } from '../storage/testing';
import type { PluginContext } from '@attraccess/plugins-backend-sdk';
import { existsSync } from 'node:fs';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fw31IdentityOutput } from '../fixtures/fw31-identity';
import type { WagoCommissioningSession } from './sessions/session.entity';
import { WagoCommissioningService } from './service';
import { WagoRuntimeArtifactsService } from '../runtime/artifacts/service';
import { runtimeBundlePreflightScript, runtimeBundleStagingCapacityPreflightScript } from '../runtime/install';
import { WagoService } from '../controllers/service';

describe('commissioning workflows with in-memory storage and mocked device transport', () => {
  let storage: WagoTestStorage;
  let directory: string;
  let service: WagoCommissioningService;
  let context: PluginContext;
  let session: WagoCommissioningSession;
  let artifacts: { has: jest.Mock; current: jest.Mock; get: jest.Mock; acquire: jest.Mock };
  const principal = { userId: 42, authenticationMethod: 'session' as const };
  const credential = { username: 'root', password: 'fixture-only' };
  const digest = 'a'.repeat(64);
  const stoppedReport =
    'version=1\nplatform=supported\nhardware=accessible\nexclusivity=clear\ndocker=installed-stopped\nconfigDocker=present\nprovision=review-start-installed-runtime\nqualification=required\n';
  const clockOutput = () =>
    `epoch=${Math.floor(Date.now() / 1000)}\nuptime=100.00\nboot=aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee\ntool=supported\n`;
  const wago = {
    registerCommissioningDiscoveryHandler: jest.fn(),
    revokeEnrollmentById: jest.fn().mockResolvedValue(undefined),
    assertRemovableWithoutManualRevocation: jest.fn().mockResolvedValue(undefined),
    createEnrollment: jest.fn().mockResolvedValue({
      id: 7,
      password: 'bootstrap-fixture',
      username: 'fixture',
      claimSecret: 'claim-fixture',
      expiresAt: new Date(Date.now() + 60_000).toISOString(),
    }),
  };

  const sessions = () => storage.tables.commissioningSessions;
  /** The stored session; fails the test when it was removed. */
  const storedSession = async (id: number) => {
    const row = await sessions().get(id);
    if (!row) throw new Error(`session ${id} is gone`);
    return row;
  };

  beforeEach(async () => {
    directory = await mkdtemp(join(tmpdir(), 'wago-workflow-fixture-'));
    storage = createWagoTestStorage();
    context = {
      storage: storage.storage,
      persistence: storage.persistence,
      secrets: { encrypt: () => 'ciphertext', decrypt: () => 'v'.repeat(43) },
      logger: { warn: jest.fn() },
      audit: { record: jest.fn().mockResolvedValue({ status: 'recorded' }) },
      getMqttServerConfig: jest.fn().mockResolvedValue({ host: 'broker.example.test', port: 8883, useTls: true }),
      getMqttCredentialProvisioning: () => ({ availableProviders: async () => [{ providerId: 'fixture' }] }),
    } as unknown as PluginContext;
    artifacts = {
      has: jest.fn().mockResolvedValue(true),
      current: jest.fn().mockResolvedValue({ digest }),
      get: jest.fn().mockResolvedValue({ digest }),
      acquire: jest.fn().mockResolvedValue({
        digest,
        bytes: 512,
        image: `ghcr.io/attraccess/wago-cc100-runtime@sha256:${digest}`,
        path: join(directory, 'runtime.tar'),
        directory,
      }),
    };
    service = new WagoCommissioningService(
      context,
      wago as unknown as WagoService,
      artifacts as unknown as WagoRuntimeArtifactsService,
    );
    await service.onApplicationBootstrap();
    session = await sessions().insert({
      hardwareId: 'fixture',
      mqttServerId: 1,
      targetHost: '10.99.0.1',
      hostKeyFingerprint: `SHA256:${'A'.repeat(43)}`,
      firmwareBaseline: '31',
      controllerName: 'Fixture',
      state: 'awaiting_delivery',
      pairingCode: 'encrypted:v1:ciphertext',
      auditLog: '[]',
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
      runtimeArtifactDigest: digest,
    });
    jest
      .spyOn(service as never, 'inspect')
      .mockResolvedValue({ firmware: fw31IdentityOutput(), codesys: 'inactive' } as never);
  });
  afterEach(async () => {
    await rm(directory, { recursive: true, force: true });
    jest.restoreAllMocks();
  });
  it.each(['verified', 'stale', 'unsupported', 'failed'])(
    'gates enrollment and TLS runtime delivery on %s clock correction',
    async (scenario) => {
      wago.createEnrollment.mockClear();
      const old = `epoch=1654436642\nuptime=100.00\nboot=aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee\ntool=${scenario === 'unsupported' ? 'unsupported' : 'supported'}\n`;
      let corrected = false;
      const order: string[] = [];
      const remote = jest.spyOn(service as never, 'sudoRunScript').mockImplementation((async (
        host,
        pin,
        passedCredential,
        script: string,
        limits,
      ) => {
        expect(host).toBe(session.targetHost);
        expect(pin).toBe(session.hostKeyFingerprint);
        expect(passedCredential).toEqual(credential);
        if (script.includes("printf 'epoch=")) {
          expect(limits).toEqual({ timeoutMs: 30000, maxOutputBytes: 4096 });
          order.push(corrected ? 'postcheck' : 'inspection');
          expect(wago.createEnrollment).not.toHaveBeenCalled();
          return corrected && scenario !== 'stale' ? clockOutput() : old;
        }
        if (script.includes('/etc/config-tools/config_clock type=utc')) {
          order.push('correct');
          expect(wago.createEnrollment).not.toHaveBeenCalled();
          if (scenario === 'failed') throw new Error('clock setter failed');
          corrected = true;
        }
        return '';
      }) as never);
      const copy = jest.spyOn(service as never, 'copyTo').mockImplementation((async () => {
        order.push('runtime');
        // The transfer takes minutes; the 15-minute enrolment must not exist yet.
        expect(wago.createEnrollment).not.toHaveBeenCalled();
      }) as never);
      const result = await service.deliver(session.id, { confirmInstall: true, temporarySsh: credential }, principal);
      if (scenario === 'verified') {
        expect(result.state).toBe('awaiting_discovery');
        expect(order).toEqual(['inspection', 'correct', 'postcheck', 'runtime', 'postcheck']);
        expect(wago.createEnrollment).toHaveBeenCalledTimes(1);
        expect(JSON.parse(result.platformReport ?? 'null').clock).toMatchObject({
          result: 'synchronized',
          action: 'synchronize',
          skewSeconds: 0,
        });
      } else {
        expect(result.state).toBe('delivery_failed');
        expect(result.failureReason).toContain('UTC');
        expect(JSON.parse(result.platformReport ?? 'null').clock.result).toBe('failed');
        expect(wago.createEnrollment).not.toHaveBeenCalled();
        expect(copy).not.toHaveBeenCalled();
      }
      remote.mockRestore();
    },
  );

  it('never inspects or changes the clock when install consent is absent', async () => {
    const remote = jest.spyOn(service as never, 'sudoRunScript');
    wago.createEnrollment.mockClear();
    await expect(service.deliver(session.id, { temporarySsh: credential }, principal)).rejects.toThrow();
    expect(remote).not.toHaveBeenCalled();
    expect(wago.createEnrollment).not.toHaveBeenCalled();
  });

  it('rechecks clock continuity after enrollment revocation and before issuing a credential', async () => {
    const now = Date.now();
    jest.spyOn(Date, 'now').mockReturnValue(now);
    jest
      .spyOn(service as never, 'sudoRunScript')
      .mockImplementation((async (_host, _pin, _credential, script: string) =>
        script.includes("printf 'epoch=") ? clockOutput() : '') as never);
    let revocations = 0;
    jest.spyOn(service as never, 'revokeSessionEnrollment').mockImplementation((async () => {
      // The application clock jumps while the old enrolment is revoked, right before the new one would be issued.
      jest.spyOn(Date, 'now').mockReturnValue(now + 10_000 * ++revocations);
    }) as never);
    wago.createEnrollment.mockClear();
    jest.spyOn(service as never, 'copyTo').mockResolvedValue(undefined as never);
    const result = await service.deliver(session.id, { confirmInstall: true, temporarySsh: credential }, principal);
    expect(result.state).toBe('delivery_failed');
    expect(result.failureReason).toContain('UTC');
    expect(wago.createEnrollment).not.toHaveBeenCalled();
  });

  it('blocks an unfinished preparation before any further host mutation', async () => {
    const token = 'c'.repeat(32);
    await sessions().update(
      { id: session.id },
      {
        platformReport: JSON.stringify({ platform: 'supported', provision: 'review-start-installed-runtime' }),
        dockerProvisionToken: token,
        dockerProvisionState: token ? 'starting' : null,
      },
    );
    const before = await storedSession(session.id);
    const remote = jest.spyOn(service as never, 'sudoRunScript');
    await expect(
      service.platform(
        session.id,
        'activate',
        {
          temporarySsh: credential,
          reviewedDockerActivation: true,
        },
        principal,
      ),
    ).rejects.toThrow('retained controller preparation');
    expect(await storedSession(session.id)).toEqual(before);
    expect(remote).not.toHaveBeenCalled();
  });

  it('activates under durable ownership and records CODESYS disabled only after preparation succeeds', async () => {
    const remote = jest.spyOn(service as never, 'sudoRunScript').mockImplementation((async (
      _host,
      _pin,
      _credential,
      script: string,
    ) => {
      const saved = await storedSession(session.id);
      expect(artifacts.acquire).toHaveBeenCalledWith();
      if (script === runtimeBundleStagingCapacityPreflightScript(512)) {
        expect(saved.dockerProvisionToken).toBeNull();
        expect(saved.dockerProvisionState).toBeNull();
        return '';
      }
      expect(saved.dockerProvisionToken).toMatch(/^[a-f0-9]{32}$/);
      expect(saved.dockerProvisionState).toBe('starting');
      expect(saved.codesysState).not.toBe('disabled');
      return '';
    }) as never);
    const result = await service.platform(
      session.id,
      'activate',
      {
        temporarySsh: credential,
        reviewedDockerActivation: true,
      },
      principal,
    );
    expect(result).toMatchObject({ dockerProvisionState: 'started', codesysState: 'disabled', failureReason: null });
    expect(result).not.toHaveProperty('dockerProvisionToken');
    expect(remote).toHaveBeenCalledTimes(2);
    expect(remote.mock.calls[0][3]).toBe(runtimeBundleStagingCapacityPreflightScript(512));
    expect(existsSync(directory)).toBe(false);
  });

  it.each(['deliver', 'activate'] as const)(
    'blocks %s before tokens, PLC preparation, clock changes or enrollment when staging is insufficient',
    async (action) => {
      wago.createEnrollment.mockClear();
      const remote = jest.spyOn(service as never, 'sudoRunScript').mockImplementation((async (
        _host,
        _pin,
        _credential,
        script: string,
      ) => {
        expect(artifacts.acquire).toHaveBeenCalledWith();
        expect(script).toBe(runtimeBundleStagingCapacityPreflightScript(512));
        const saved = await storedSession(session.id);
        expect(saved.dockerProvisionToken).toBeNull();
        expect(saved.deliveryToken).toBeNull();
        throw new Error('Insufficient runtime storage');
      }) as never);
      const copy = jest.spyOn(service as never, 'copyTo');
      const result =
        action === 'deliver'
          ? await service.deliver(session.id, { confirmInstall: true, temporarySsh: credential }, principal)
          : await service.platform(
              session.id,
              'activate',
              { reviewedDockerActivation: true, temporarySsh: credential },
              principal,
            );
      expect(result.failureReason).toBeTruthy();
      expect(remote).toHaveBeenCalledTimes(1);
      expect(wago.createEnrollment).not.toHaveBeenCalled();
      expect(copy).not.toHaveBeenCalled();
      expect(await storedSession(session.id)).toMatchObject({
        dockerProvisionToken: null,
        dockerProvisionState: null,
        deliveryToken: null,
        enrollmentId: null,
      });
      expect(existsSync(directory)).toBe(false);
    },
  );

  it.each(['deliver', 'activate'] as const)(
    'never bypasses staging in %s when verified bytes are unavailable',
    async (action) => {
      artifacts.acquire.mockResolvedValue({
        digest: digest,
        directory: directory,
        path: join(directory, 'runtime.tar'),
      });
      const remote = jest.spyOn(service as never, 'sudoRunScript');
      wago.createEnrollment.mockClear();
      if (action === 'deliver')
        await service.deliver(session.id, { confirmInstall: true, temporarySsh: credential }, principal);
      else
        await service.platform(
          session.id,
          'activate',
          { reviewedDockerActivation: true, temporarySsh: credential },
          principal,
        );
      expect(remote).not.toHaveBeenCalled();
      expect(wago.createEnrollment).not.toHaveBeenCalled();
      expect((await storedSession(session.id)).dockerProvisionToken).toBeNull();
      expect(existsSync(directory)).toBe(false);
    },
  );

  it('replaces a legacy session digest with the current release when acquiring a delivery snapshot', async () => {
    const currentDigest = 'b'.repeat(64);
    artifacts.acquire.mockResolvedValue({ digest: currentDigest, bytes: 512, directory: directory });
    const bundle = await service['acquireRuntimeBundle'](session);
    expect(artifacts.acquire).toHaveBeenCalledWith();
    expect(bundle.digest).toBe(currentDigest);
    expect((await storedSession(session.id)).runtimeArtifactDigest).toBe(currentDigest);
  });

  it('delivers the current build to a legacy session whose stored digest belongs to an older build', async () => {
    const currentDigest = 'b'.repeat(64);
    const currentPath = join(directory, 'current-build.tar');
    artifacts.current.mockResolvedValue({ digest: currentDigest });
    artifacts.acquire.mockResolvedValue({
      digest: currentDigest,
      bytes: 512,
      directory: directory,
      path: currentPath,
      image: `ghcr.io/attraccess/wago-cc100-runtime@sha256:${currentDigest}`,
    });
    jest
      .spyOn(service as never, 'sudoRunScript')
      .mockImplementation((async (_host, _pin, _credential, script: string) =>
        script.includes("printf 'epoch=") ? clockOutput() : '') as never);
    const copy = jest.spyOn(service as never, 'copyTo').mockResolvedValue(undefined as never);
    const result = await service.deliver(session.id, { confirmInstall: true, temporarySsh: credential }, principal);
    expect(result.state).toBe('awaiting_discovery');
    expect(copy.mock.calls[0]).toContain(currentPath);
    expect(artifacts.acquire).toHaveBeenCalledWith();
    expect((await storedSession(session.id)).runtimeArtifactDigest).toBe(currentDigest);
  });

  it('does not transfer a snapshot after the current release changes mid-delivery', async () => {
    artifacts.current.mockResolvedValueOnce({ digest: digest }).mockResolvedValue({ digest: 'b'.repeat(64) });
    jest
      .spyOn(service as never, 'sudoRunScript')
      .mockImplementation((async (_host, _pin, _credential, script: string) =>
        script.includes("printf 'epoch=") ? clockOutput() : '') as never);
    const copy = jest.spyOn(service as never, 'copyTo');
    const result = await service.deliver(session.id, { confirmInstall: true, temporarySsh: credential }, principal);
    expect(result.state).toBe('delivery_failed');
    expect(copy).not.toHaveBeenCalled();
    expect(artifacts.current).toHaveBeenCalledTimes(2);
  });

  it('fails visibly instead of claiming an obsolete runtime when the release changes during SSH transfer', async () => {
    jest
      .spyOn(service as never, 'sudoRunScript')
      .mockImplementation((async (_host, _pin, _credential, script: string) =>
        script.includes("printf 'epoch=") ? clockOutput() : '') as never);
    jest.spyOn(service as never, 'copyTo').mockImplementation((async () => {
      artifacts.current.mockResolvedValue({ digest: 'b'.repeat(64) });
    }) as never);
    wago.createEnrollment.mockClear();
    const result = await service.deliver(session.id, { confirmInstall: true, temporarySsh: credential }, principal);
    expect(result.state).toBe('delivery_failed');
    expect(result.failureReason).toContain('runtime release changed');
    expect((await storedSession(session.id)).deliveryToken).not.toBeNull();
    // The obsolete image was only staged: no enrolment was ever created for it.
    expect(wago.createEnrollment).not.toHaveBeenCalled();
  });

  it('allows inactive Docker through staging, then activates before full hardware and capacity checks', async () => {
    let active = false;
    const order: string[] = [];
    wago.createEnrollment.mockClear();
    jest.spyOn(service as never, 'sudoRunScript').mockImplementation((async (
      _host,
      _pin,
      _credential,
      script: string,
    ) => {
      if (script === runtimeBundleStagingCapacityPreflightScript(512)) {
        expect(active).toBe(false);
        expect(script).not.toContain('docker info');
        order.push('staging');
      } else if (script.includes('runtime-version=0')) {
        expect(order).toEqual(['staging']);
        active = true;
        order.push('prepare');
      } else if (script === runtimeBundlePreflightScript(512)) {
        expect(active).toBe(true);
        expect(script).toContain('codesys-active');
        order.push('full');
      } else if (script.includes("printf 'epoch=")) {
        expect(order).toEqual(['staging', 'prepare', 'full']);
        return clockOutput();
      }
      return '';
    }) as never);
    jest.spyOn(service as never, 'copyTo').mockResolvedValue(undefined as never);
    const result = await service.deliver(session.id, { confirmInstall: true, temporarySsh: credential }, principal);
    expect(result.state).toBe('awaiting_discovery');
    expect(order).toEqual(['staging', 'prepare', 'full']);
    expect(artifacts.acquire).toHaveBeenCalledTimes(1);
    expect(wago.createEnrollment).toHaveBeenCalledTimes(1);
  });

  it('requires explicit destructive preparation approval', async () => {
    const remote = jest.spyOn(service as never, 'sudoRunScript');
    await expect(service.platform(session.id, 'activate', { temporarySsh: credential }, principal)).rejects.toThrow(
      'Explicit Docker',
    );
    expect(remote).not.toHaveBeenCalled();
  });

  it.each(['starting', 'recovering'])(
    'retains interrupted %s preparation for explicit cleanup after restart',
    async (state) => {
      await sessions().update(
        { id: session.id },
        { dockerProvisionToken: 'c'.repeat(32), dockerProvisionState: state },
      );
      const remote = jest.spyOn(service as never, 'sudoRunScript');
      await service.onApplicationBootstrap();
      expect(await storedSession(session.id)).toMatchObject({
        dockerProvisionToken: 'c'.repeat(32),
        dockerProvisionState: 'recovery_required',
      });
      expect(remote).not.toHaveBeenCalled();
    },
  );

  it('fails closed before enrollment or delivery when active CODESYS cannot be disabled', async () => {
    jest.spyOn(service as never, 'inspect').mockResolvedValue({
      firmware: fw31IdentityOutput(),
      codesys: 'active',
    } as never);
    jest
      .spyOn(service as never, 'sudoRunScript')
      .mockResolvedValueOnce('' as never)
      .mockRejectedValue(new Error('private remote output') as never);
    const copy = jest.spyOn(service as never, 'copyTo');
    wago.createEnrollment.mockClear();
    const result = await service.deliver(session.id, { temporarySsh: credential, confirmInstall: true }, principal);
    expect(result).toMatchObject({
      state: 'delivery_failed',
      codesysState: 'active',
      dockerProvisionState: 'recovery_required',
    });
    expect(result.failureReason).toContain('permanently disabled');
    expect(result.failureReason).not.toContain('private remote output');
    expect(wago.createEnrollment).not.toHaveBeenCalled();
    expect(copy).not.toHaveBeenCalled();
  });

  it('retains an old restored token when final lifecycle reconciliation fails', async () => {
    const token = 'c'.repeat(32);
    await sessions().update(
      { id: session.id },
      {
        dockerProvisionToken: token,
        dockerProvisionState: 'restored',
      },
    );
    jest.spyOn(service as never, 'sudoRunScript').mockRejectedValue(new Error('unresolved-lifecycle-effects') as never);
    const result = await service.platform(
      session.id,
      'recover',
      {
        temporarySsh: credential,
        reviewedDockerActivation: true,
      },
      principal,
    );
    expect(result.dockerProvisionState).toBe('recovery_required');
    expect(result.failureReason).toContain('cleanup remains unverified');
    expect((await storedSession(session.id)).dockerProvisionToken).toBe(token);
  });

  it('resolves the current artifact and carries an existing Docker token into the runtime transaction', async () => {
    const remote = jest
      .spyOn(service as never, 'sudoRunScript')
      .mockImplementation((async (_host, _pin, _credential, script: string) =>
        script.includes("printf 'epoch=")
          ? `epoch=${Math.floor(Date.now() / 1000)}\nuptime=100.00\nboot=aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee\ntool=supported\n`
          : stoppedReport) as never);
    await service.platform(session.id, 'inspect', { temporarySsh: credential }, principal);
    await sessions().update(
      { id: session.id },
      {
        dockerProvisionToken: 'c'.repeat(32),
        dockerProvisionState: 'started',
      },
    );
    const saved = await storedSession(session.id);
    expect(saved.dockerProvisionToken).toMatch(/^[a-f0-9]{32}$/);
    const copy = jest.spyOn(service as never, 'copyTo').mockResolvedValue(undefined as never);
    const delivered = await service.deliver(session.id, { confirmInstall: true, temporarySsh: credential }, principal);
    expect(delivered.state).toBe('awaiting_discovery');
    expect(artifacts.acquire).toHaveBeenCalledWith();
    expect(copy.mock.calls[0][4]).toContain(saved.dockerProvisionToken);
    const script = remote.mock.calls.at(-1)?.[3] as string;
    expect(script).toContain(saved.dockerProvisionToken);
    expect(script).toContain('WAGO_HARDWARE_PROFILE=cc100-751-9301-fw31-digital-v1');
    expect(script).toContain('--user 10001:10001 --cap-drop ALL');
    expect(JSON.stringify(delivered)).not.toContain('bootstrap-fixture');
    expect((await service.list())[0]).not.toHaveProperty('deliveryToken');
    expect((await service.list())[0]).not.toHaveProperty('initiatingPrincipal');
  });

  it('retries only preparation acknowledgement after runtime cleanup and preparation containment succeeded', async () => {
    const token = 'd'.repeat(32);
    await sessions().update(
      { id: session.id },
      {
        state: 'delivery_failed',
        deliveryToken: token,
        dockerProvisionToken: token,
        dockerProvisionState: 'started',
      },
    );
    const remote = jest
      .spyOn(service as never, 'sudoRunScript')
      .mockResolvedValueOnce('' as never) // runtime cleanup
      .mockResolvedValueOnce('' as never) // runtime acknowledgement
      .mockResolvedValueOnce('' as never) // preparation containment
      .mockRejectedValueOnce(new Error('lost preparation acknowledgement') as never);
    const input = { confirmInstall: true, temporarySsh: credential };
    const failed = await service.recover(session.id, input, principal);
    expect(failed).toMatchObject({ state: 'recovery_revocation_pending', dockerProvisionState: 'restored' });
    expect((await storedSession(session.id)).dockerProvisionToken).toBe(token);
    remote.mockClear().mockResolvedValue('' as never);
    const result = await service.recover(session.id, input, principal);
    expect(remote).toHaveBeenCalledTimes(2); // runtime receipt acknowledgement + preparation finish only
    expect(result).toMatchObject({ state: 'delivery_failed', dockerProvisionState: null, failureReason: null });
    expect(result.runtimeRecoveryAvailable).toBeUndefined();
    expect((await storedSession(session.id)).dockerProvisionToken).toBeNull();
  });

  it('retains matching preparation ownership for cleanup when upload fails before a remote runtime journal exists', async () => {
    const remote = jest
      .spyOn(service as never, 'sudoRunScript')
      .mockImplementation((async (_host, _pin, _credential, script: string) =>
        script.includes("printf 'epoch=") ? clockOutput() : '') as never);
    jest.spyOn(service as never, 'copyTo').mockRejectedValue(new Error('connection failed before stdin') as never);
    const input = { confirmInstall: true, temporarySsh: credential };
    expect(await service.deliver(session.id, input, principal)).toMatchObject({
      state: 'delivery_failed',
      runtimeRecoveryAvailable: true,
    });
    const failed = await storedSession(session.id);
    expect(failed.deliveryToken).toBe(failed.dockerProvisionToken);
    expect(failed.deliveryToken).toMatch(/^[a-f0-9]{32}$/);
    remote.mockClear();
    const recovered = await service.recover(session.id, input, principal);
    expect(remote.mock.calls[0][3]).toContain('No preparation recovery ownership');
    expect(remote.mock.calls[0][3]).toContain(failed.deliveryToken);
    expect(recovered).toMatchObject({ state: 'delivery_failed', dockerProvisionState: null, failureReason: null });
    expect(recovered.runtimeRecoveryAvailable).toBeUndefined();
  });

  it('retains tokened recovery after a forced removal, without exposing the token', async () => {
    const controller = await storage.tables.controllers.insert(
      controllerRow({ hardwareId: session.hardwareId, trustState: 'claimed', mqttServerId: 1 }),
    );
    await sessions().update({ id: session.id }, { deliveryToken: 'b'.repeat(32) });
    const remove = async (assertOwned: () => Promise<void>) => {
      await assertOwned();
      await storage.tables.controllers.delete({ id: controller.id });
      return session.hardwareId;
    };
    // Without a way to clean up the device, only force delete removes a claimed controller.
    await expect(service.removeControllerSafely(controller.id, remove)).rejects.toThrow(
      'This controller has no managed SSH access, so Attraccess cannot clean up the CC100. Use Force delete;',
    );
    expect(await storage.tables.controllers.get(controller.id)).not.toBeNull();
    await service.removeControllerSafely(controller.id, remove, true);
    const retained = (await service.list())[0];
    expect(retained).toMatchObject({ state: 'revoked', runtimeRecoveryAvailable: true });
    expect(retained).not.toHaveProperty('deliveryToken');
    jest.spyOn(service as never, 'sudoRunScript').mockResolvedValue('' as never);
    const restored = await service.recover(session.id, {
      confirmInstall: true,
      temporarySsh: credential,
    });
    expect(restored.progressStep).toBe('Runtime installation cleaned up');
    expect(restored.runtimeRecoveryAvailable).toBeUndefined();
  });

  describe('removing a managed controller', () => {
    const order: string[] = [];
    const managedRuntime = () => ({
      assertNetworkSettled: jest.fn(async () => undefined),
      assertRemovable: jest.fn(async () => undefined),
      decommission: jest.fn(async () => void order.push('decommission')),
      retire: jest.fn(async () => void order.push('retire')),
      forgetAccess: jest.fn(async () => void order.push('forget')),
      hasAccess: jest.fn(async () => true),
    });
    const remove = async () => {
      order.push('remove');
      await storage.tables.controllers.delete({ id: 9 });
      return session.hardwareId;
    };
    let managed: ReturnType<typeof managedRuntime>;

    beforeEach(async () => {
      order.length = 0;
      managed = managedRuntime();
      Reflect.set(service, 'managedRuntime', managed);
      await storage.tables.controllers.insert(
        controllerRow({ id: 9, hardwareId: session.hardwareId, trustState: 'claimed', mqttServerId: 1 }),
      );
      await sessions().update({ id: session.id }, { deliveryToken: 'b'.repeat(32) });
    });

    it('cleans up the device before it deletes the registration and everything kept for recovery', async () => {
      await service.removeControllerSafely(9, remove);
      expect(order).toEqual(['decommission', 'remove', 'retire', 'forget']);
      expect(await sessions().get(session.id)).toBeNull();
    });

    it('deletes nothing when the device cleanup stops', async () => {
      managed.decommission.mockRejectedValue(new Error('Removal stopped'));
      await expect(service.removeControllerSafely(9, remove)).rejects.toThrow('Removal stopped');
      expect(order).toEqual([]);
      expect(await storage.tables.controllers.get(9)).not.toBeNull();
      expect(await sessions().get(session.id)).not.toBeNull();
    });

    it('keeps a session whose SSH management key on a non-root account is still enrolled', async () => {
      await storage.tables.management.insert({
        controllerId: 9,
        metadataJson: JSON.stringify({
          target: { controllerId: 9, host: session.targetHost, hostKeyFingerprint: session.hostKeyFingerprint },
          state: 'key_enrolled',
          inspection: null,
          mode: null,
          exceptions: [],
          support: 'qualification_required',
          reviewToken: null,
          reviewedAt: null,
          transaction: null,
          keyFingerprint: null,
          failure: null,
        }),
      });
      await sessions().update({ id: session.id }, { managementControllerId: 9 });
      await service.removeControllerSafely(9, remove);
      expect(order).toEqual(['decommission', 'remove', 'retire', 'forget']);
      expect(await sessions().get(session.id)).toMatchObject({
        state: 'revoked',
        managementControllerId: 9,
        progressDetail: expect.stringContaining('SSH management key on its non-root account remains'),
      });
    });

    it('stops before the device is reset when manual broker revocation is required', async () => {
      const conflict = new ConflictException('Manual credential revocation is required: Remove it.');
      wago.assertRemovableWithoutManualRevocation.mockRejectedValueOnce(conflict).mockRejectedValueOnce(conflict);
      await expect(service.removeControllerSafely(9, remove)).rejects.toBe(conflict);
      await expect(service.removeControllerSafely(9, remove, true)).rejects.toBe(conflict);
      expect(managed.decommission).not.toHaveBeenCalled();
      expect(order).toEqual([]);
      expect(await storage.tables.controllers.get(9)).not.toBeNull();
      expect(await sessions().get(session.id)).not.toBeNull();
    });

    it('passes the operator confirmation to the check, the removal and the session cleanup, and still resets the device', async () => {
      const options = { manuallyRevoked: [{ mqttServerId: 1, username: 'wago-controller-x' }] };
      const removeWithOptions = jest.fn(remove);
      await sessions().update({ id: session.id }, { enrollmentId: 7 });
      await service.removeControllerSafely(9, removeWithOptions, false, options);
      expect(wago.assertRemovableWithoutManualRevocation).toHaveBeenCalledWith(9, options);
      expect(removeWithOptions).toHaveBeenCalledWith(expect.any(Function), options);
      expect(wago.revokeEnrollmentById).toHaveBeenCalledWith(7, expect.any(Function), options);
      expect(order).toEqual(['decommission', 'remove', 'retire', 'forget']);
    });

    it('passes no confirmation to the session cleanup of a plain removal', async () => {
      await sessions().update({ id: session.id }, { enrollmentId: 7 });
      await service.removeControllerSafely(9, remove, true);
      expect(wago.revokeEnrollmentById).toHaveBeenCalledWith(7, expect.any(Function), {});
    });

    it('leaves the manual check of a controller without sessions to the removal itself', async () => {
      await sessions().delete({ id: session.id });
      const conflict = new ConflictException('Manual credential revocation is required: Remove it.');
      const refusing = jest.fn(async () => {
        throw conflict;
      });
      await expect(service.removeControllerSafely(9, refusing, true)).rejects.toBe(conflict);
      expect(refusing).toHaveBeenCalledWith(expect.any(Function), {});
      expect(managed.decommission).not.toHaveBeenCalled();
      expect(await storage.tables.controllers.get(9)).not.toBeNull();
    });

    it('does not touch the device on force delete and keeps the recovery credentials', async () => {
      await service.removeControllerSafely(9, remove, true);
      expect(order).toEqual(['remove', 'retire']);
      expect(await sessions().get(session.id)).toMatchObject({ state: 'revoked' });
    });
  });

  it('retires also a newer unfinished session when a claim succeeds in the running server', async () => {
    const { id: _id, ...values } = session;
    void _id;
    const newer = await sessions().insert(values);
    await service['retireSupersededSessions'](session.hardwareId, session.id);
    expect(newer.id).toBeGreaterThan(session.id);
    expect((await storedSession(newer.id)).state).toBe('revoked');
  });

  it('retires superseded sessions without deadlocking a queued revocation', async () => {
    const { id: _id, ...values } = session;
    void _id;
    const second = await sessions().insert(values);
    let entered!: () => void;
    let proceed!: () => void;
    const ready = new Promise<void>((resolve) => {
      entered = resolve;
    });
    const next = new Promise<void>((resolve) => {
      proceed = resolve;
    });
    const first = service['withControllerLock'](session.id, async () => {
      entered();
      await next;
      await service['retireSupersededSessions'](session.hardwareId, session.id);
    });
    await ready;
    const revoke = service.revoke(second.id);
    await new Promise((resolve) => setImmediate(resolve));
    proceed();
    await Promise.all([first, revoke]);
    expect((await storedSession(second.id)).state).toBe('revoked');
  });

  it('allows session deletion after read-only management inspection without requiring impossible rollback', async () => {
    await storage.tables.management.insert({
      controllerId: 9,
      metadataJson: JSON.stringify({
        target: {
          controllerId: 9,
          host: session.targetHost,
          hostKeyFingerprint: session.hostKeyFingerprint,
        },
        state: 'inspected',
        inspection: null,
        mode: null,
        exceptions: [],
        support: 'qualification_required',
        reviewToken: null,
        reviewedAt: null,
        transaction: null,
        keyFingerprint: null,
        failure: null,
      }),
    });
    await sessions().update({ id: session.id }, { managementControllerId: 9 });
    await service.remove(session.id);
    expect(await sessions().get(session.id)).toBeNull();
  });

  it('does not retain an inspection-only session after controller registration removal', async () => {
    await storage.tables.controllers.insert(
      controllerRow({ id: 9, hardwareId: session.hardwareId, trustState: 'claimed', mqttServerId: 1 }),
    );
    await storage.tables.management.insert({
      controllerId: 9,
      metadataJson: JSON.stringify({
        target: {
          controllerId: 9,
          host: session.targetHost,
          hostKeyFingerprint: session.hostKeyFingerprint,
        },
        state: 'inspected',
        inspection: null,
        mode: null,
        exceptions: [],
        support: 'qualification_required',
        reviewToken: null,
        reviewedAt: null,
        transaction: null,
        keyFingerprint: null,
        failure: null,
      }),
    });
    await sessions().update({ id: session.id }, { managementControllerId: 9 });
    await service.removeControllerSafely(
      9,
      async (assertOwned) => {
        await assertOwned();
        await storage.tables.controllers.delete({ id: 9 });
        return session.hardwareId;
      },
      true,
    );
    expect(await service.list()).toEqual([]);
  });

  describe('starting enrolment again', () => {
    const token = 'e'.repeat(32);
    const input = { confirmInstall: true, temporarySsh: credential };
    const waitFor = (enrollmentExpiresAt: string) =>
      sessions().update(
        { id: session.id },
        { state: 'awaiting_discovery', deliveryToken: token, enrollmentId: 7, enrollmentExpiresAt },
      );
    const remoteScripts = () =>
      jest
        .spyOn(service as never, 'sudoRunScript')
        .mockImplementation((async (_host, _pin, _credential, script: string) =>
          script.includes("printf 'epoch=") ? clockOutput() : '') as never);

    const imageId = `sha256:${'b'.repeat(64)}`;

    beforeEach(() => {
      artifacts.current.mockResolvedValue({
        digest,
        imageId,
        manifest: { hardware: { profile: 'cc100-751-9301-fw31-digital-rtu-v1' } },
      });
      wago.createEnrollment.mockResolvedValueOnce({
        id: 8,
        password: 'second-bootstrap-fixture',
        username: 'second',
        claimSecret: 'second-claim-fixture',
        expiresAt: new Date(Date.now() + 15 * 60_000).toISOString(),
      });
    });

    it('issues a new enrolment and redelivers it to the installed runtime', async () => {
      await waitFor(new Date(Date.now() - 1000).toISOString());
      const remote = remoteScripts();
      wago.createEnrollment.mockClear();
      wago.revokeEnrollmentById.mockClear();
      const result = await service.restartEnrollment(session.id, input, principal);
      expect(result).toMatchObject({ state: 'awaiting_discovery', failureReason: null, enrollmentId: 8 });
      expect(Date.parse(result.enrollmentExpiresAt as string)).toBeGreaterThan(Date.now());
      expect(wago.revokeEnrollmentById).toHaveBeenCalledWith(7, expect.any(Function));
      const redelivery = remote.mock.calls.at(-1)?.[3] as string;
      expect(redelivery).toContain('No open runtime installation to enrol again');
      expect(redelivery).toContain(token);
      // The installed release: its image identity, announced to the runtime and checked on the controller.
      expect(redelivery).toContain(`= '${imageId}' || fail 'The installed runtime image is not the current release'`);
      const environment = /printf '%s' '([A-Za-z0-9+/=]+)' \| base64 -d > "\$config\/runtime\.env\.next"/.exec(
        redelivery,
      );
      expect(Buffer.from(environment?.[1] ?? '', 'base64').toString()).toContain(`WAGO_RUNTIME_IMAGE_ID=${imageId}\n`);
      expect(redelivery).toContain('/dev/ttySTM1');
      expect(artifacts.acquire).not.toHaveBeenCalled();
    });

    it('is refused, before touching the controller or its enrolment, after the runtime release changed', async () => {
      await waitFor(new Date(Date.now() - 1000).toISOString());
      artifacts.current.mockResolvedValue({ digest: 'f'.repeat(64), imageId, manifest: { hardware: {} } });
      const remote = remoteScripts();
      wago.createEnrollment.mockClear();
      wago.revokeEnrollmentById.mockClear();
      await expect(service.restartEnrollment(session.id, input, principal)).rejects.toThrow(
        'clean up the installation and start the commissioning again',
      );
      expect(remote).not.toHaveBeenCalled();
      expect(wago.createEnrollment).not.toHaveBeenCalled();
      expect(wago.revokeEnrollmentById).not.toHaveBeenCalled();
      expect((await storedSession(session.id)).enrollmentId).toBe(7);
    });

    it('is refused while the current enrolment can still be used', async () => {
      wago.createEnrollment.mockReset();
      wago.createEnrollment.mockResolvedValue({ id: 7 } as never);
      await waitFor(new Date(Date.now() + 60_000).toISOString());
      const remote = remoteScripts();
      wago.createEnrollment.mockClear();
      await expect(service.restartEnrollment(session.id, input, principal)).rejects.toThrow('expired enrolment');
      expect(remote).not.toHaveBeenCalled();
      expect(wago.createEnrollment).not.toHaveBeenCalled();
    });

    it('stays available, without a live credential, when the redelivery fails', async () => {
      await waitFor(new Date(Date.now() - 1000).toISOString());
      jest.spyOn(service as never, 'sudoRunScript').mockImplementation((async (
        _host,
        _pin,
        _credential,
        script: string,
      ) => {
        if (script.includes("printf 'epoch=")) return clockOutput();
        throw new Error('secret remote output');
      }) as never);
      wago.revokeEnrollmentById.mockClear();
      const result = await service.restartEnrollment(session.id, input, principal);
      expect(result).toMatchObject({ state: 'awaiting_discovery', enrollmentId: null, enrollmentExpiresAt: null });
      expect(result.failureReason).toContain('Starting enrolment again failed');
      expect(JSON.stringify(result)).not.toContain('secret');
      expect(wago.revokeEnrollmentById).toHaveBeenCalledWith(8, expect.any(Function));
    });
  });
});
