import { MANAGEMENT_INSPECTION_COMMAND, parseManagementInspection } from '../management/inspection';
import { isManagedDropbearVersion } from '../management/model';

import {
  ConflictException,
  Inject,
  Injectable,
  OnApplicationBootstrap,
  OnModuleDestroy,
  Optional,
} from '@nestjs/common';

import { rm } from 'node:fs/promises';

import { PLUGIN_CONTEXT, PluginContext } from '@attraccess/plugins-backend-sdk';

import { WagoService } from '../controllers/service';

import { assertCommissioningBroker } from './delivery/preflight';

import { CommissioningPrincipal } from './audit';

import { WagoRuntimeArtifactCatalog } from '../runtime/artifacts/catalog';
import { WagoRuntimeArtifactsService } from '../runtime/artifacts/service';

import { WagoCommissioningReadiness } from './readiness/readiness';

import { WagoManagedRuntimeService } from '../runtime/managed/service';

import { DeliveryInput } from './model';

import { CommissioningSessionResponse } from './model';

import { DeliveryAttempt } from './delivery/delivery-attempt';

import { requireDeliveryCredentials } from './model';

import { WagoCommissioningTimeoutError } from './delivery/progress';

import { WagoCommissioningSession } from './sessions/session.entity';

import {
  RuntimeReleaseChangedError,
  WagoControllerLockError,
  WagoRuntimeUploadError,
  WagoStorageCapacityError,
} from './model';

import { WagoManagedProvisioningError } from '../runtime/managed/provisioning/provisioning-error';

import { randomBytes } from 'node:crypto';

import { fingerprintLines, isPlaceholderHostKey, scanKeysOrNone, type ScannedHostKey } from './delivery/host-identity';

import {
  hardwareIdFor,
  HOST_KEY_REPLACED_DETAIL,
  HOST_KEY_REPLACED_STEP,
  HOST_KEY_REPLACEMENT_DETAIL,
  HOST_KEY_REPLACEMENT_FAILED,
  HOST_KEY_REPLACEMENT_MISMATCH,
  HOST_KEY_REPLACEMENT_STEP,
  replacePlaceholderHostKeys,
} from './delivery/host-key-replacement';

import { commissionClock } from './delivery/clock';

import { RuntimeDeliveryBundle } from './model';

import { TemporarySshCredential } from './model';

import { runtimeBundlePreflightScript } from '../runtime/install';
import { runtimeBundleDeliveryScript, runtimeBundleStageScript } from '../runtime/delivery';

import { type WagoCommissioningPreflightReport } from '../../shared/commissioning';

import { controllerSupport, CONTROLLER_IDENTITY_UNREADABLE } from './controller-support';

import { IDENTITY_REFUSAL_NEXT_STEP, isIdentityRefusal } from './identity-refusal';

import { WagoSshError } from './delivery/ssh-errors';

import { managedProvisionPreflightScript } from '../runtime/managed/provisioning/provision';

import { WagoCommissioningEnrollment } from './delivery/enrollment';

export { runtimeBundleInstallScript } from '../runtime/install';

export { WagoStorageCapacityError, WagoControllerLockError, WagoRuntimeUploadError } from './model';

export { controllerSupport } from './controller-support';

export { shellQuote } from './model';

@Injectable()
export class WagoCommissioningService
  extends WagoCommissioningEnrollment
  implements OnApplicationBootstrap, OnModuleDestroy
{
  constructor(
    @Inject(PLUGIN_CONTEXT) context: PluginContext,
    @Inject(WagoService) wago: WagoService,
    @Optional() @Inject(WagoRuntimeArtifactsService) artifacts?: WagoRuntimeArtifactCatalog,
    @Optional() @Inject(WagoCommissioningReadiness) readiness?: WagoCommissioningReadiness,
    @Optional() @Inject(WagoManagedRuntimeService) managedRuntime?: WagoManagedRuntimeService,
  ) {
    super(context, wago, artifacts, readiness, managedRuntime);
  }

  protected async toResponse(session: WagoCommissioningSession): Promise<CommissioningSessionResponse> {
    return {
      ...(await super.toResponse(session)),
      deliveryRetryable: !(session.state === 'delivery_failed' && isIdentityRefusal(session.failureReason)),
    };
  }

  protected async deliverWhileLocked(
    id: number,
    input: DeliveryInput,
    principal: CommissioningPrincipal | null = null,
  ): Promise<CommissioningSessionResponse> {
    const session = await this.loadDeliverableSession(id);
    const credential = requireDeliveryCredentials(input);
    if (principal) session.initiatingPrincipal = JSON.stringify(principal);
    await this.requireRuntimeArtifact();

    let pairingCode: string;
    try {
      pairingCode = this.decryptVerifier(session);
    } catch {
      await this.invalidateVerifier(session);
      return this.toResponse(session);
    }
    const attempt: DeliveryAttempt = {
      enrollmentExpiresAt: null,
      credentialsTouched: false,
      safeFailure: 'Delivery failed. Controller recovery may be required; check access and runtime prerequisites.',
    };

    try {
      const broker = await this.context.getMqttServerConfig(session.mqttServerId);
      if (!broker) throw new ConflictException('MQTT server not found');
      try {
        assertCommissioningBroker(broker);
      } catch (error) {
        if (error instanceof ConflictException) attempt.safeFailure = error.message;
        throw error;
      }
      const providers = await this.context.getMqttCredentialProvisioning().availableProviders(session.mqttServerId);
      if (!providers.length) {
        attempt.safeFailure =
          'Automatic MQTT credential provisioning is unavailable for this server. Check its MQTT settings.';
        throw new Error(attempt.safeFailure);
      }
      attempt.bundle = await this.acquireRuntimeBundle(session);
      await this.assertCurrentRuntimeBundle(attempt.bundle);
      await this.prepareDelivery(session, credential, attempt.bundle, input, attempt);
      await this.transferDelivery(session, credential, attempt.bundle, broker, pairingCode, input, attempt);

      if (this.managedRuntime) {
        attempt.safeFailure =
          'Managed SSH provisioning failed. Use the audited recovery action for the generated root credential before retrying cleanup.';
        await this.updateProgress(
          session,
          90,
          'Provisioning managed SSH',
          'Rotating root recovery and provisioning encrypted key-only management access for automatic updates.',
        );
        const guard = this.operationContext.getStore();
        if (!guard) throw new Error('Controller operation ownership unavailable');
        const managementPeer = parseManagementInspection(
          await this.run(session.targetHost, session.hostKeyFingerprint, credential, MANAGEMENT_INSPECTION_COMMAND),
        );
        if (managementPeer.ssh !== 'dropbear' || !isManagedDropbearVersion(managementPeer.dropbearVersion))
          throw new Error('Managed SSH requires the Dropbear 2025.88 (FW31) or 2025.89 (FW32) peer');
        await this.managedRuntime.enrol(
          session,
          (script) =>
            this.sudoRunScript(session.targetHost, session.hostKeyFingerprint, credential, script, {
              // The live supervisor's bounded safety gate can hold install.lock for 300s.
              timeoutMs: 375000,
              maxOutputBytes: 4096,
              managementDiagnostic: true,
            }),
          guard.signal,
        );
        await this.assertCurrentRuntimeBundle(attempt.bundle);
      }

      session.state = 'awaiting_discovery';
      session.enrollmentExpiresAt = attempt.enrollmentExpiresAt;
      session.failureReason = null;
      session.progressPercent = 100;
      session.progressStep = 'Waiting for controller connection';
      session.progressDetail =
        'Runtime delivered. Waiting for the controller to connect and complete its automatic claim.';
      return this.toResponse(await this.save(session, 'bootstrap_delivered'));
    } catch (error) {
      return await this.failDelivery(session, error, attempt);
    } finally {
      if (attempt.bundle) await rm(attempt.bundle.directory, { recursive: true, force: true });
    }
  }

  protected async failDelivery(
    session: WagoCommissioningSession,
    error: unknown,
    attempt: DeliveryAttempt,
  ): Promise<CommissioningSessionResponse> {
    await this.transferWrites.get(session.id);
    if (
      error instanceof WagoCommissioningTimeoutError ||
      error instanceof WagoRuntimeUploadError ||
      error instanceof RuntimeReleaseChangedError ||
      error instanceof WagoStorageCapacityError ||
      error instanceof WagoControllerLockError ||
      error instanceof WagoManagedProvisioningError ||
      error instanceof WagoSshError
    )
      attempt.safeFailure = error.message;
    if (attempt.credentialsTouched && session.enrollmentId !== null) {
      try {
        await this.revokeSessionEnrollment(session);
      } catch {
        session.state = 'delivery_failed';
        session.enrollmentExpiresAt = null;
        session.progressStep = 'Delivery failed';
        session.progressDetail = 'Credential revocation requires attention before delivery can be retried.';
        session.failureReason = 'Delivery failed; bootstrap credential revocation requires attention.';
        return this.toResponse(await this.save(session, 'enrollment_revocation_failed'));
      }
    }
    session.state = 'delivery_failed';
    session.enrollmentExpiresAt = null;
    session.progressStep = 'Delivery failed';
    session.progressDetail =
      error instanceof WagoManagedProvisioningError && !session.deliveryToken && !session.dockerProvisionToken
        ? 'No controller preparation started. Correct the managed SSH prerequisite and retry installation.'
        : error instanceof WagoStorageCapacityError
          ? 'Free space on the CC100, then retry installation.'
          : error instanceof WagoControllerLockError
            ? 'The CC100 was busy. No preparation started; retry installation.'
            : isIdentityRefusal(attempt.safeFailure)
              ? IDENTITY_REFUSAL_NEXT_STEP
              : 'Review the blocker. Clean up any interrupted preparation or runtime installation before retrying. Cleanup will not restore CODESYS or previous workloads.';
    session.failureReason = attempt.safeFailure;
    return this.toResponse(await this.save(session, 'delivery_failed'));
  }

  /**
   * Replaces WAGO's public placeholder host keys before anything else changes the controller, and pins the key the
   * controller created. Nothing to do for a controller that serves only keys of its own.
   */
  protected async replaceFactoryHostKey(
    session: WagoCommissioningSession,
    credential: TemporarySshCredential,
    attempt: DeliveryAttempt,
  ) {
    // A genuine pin needs nothing: a leftover placeholder next to it (FW32 between its post-update restarts) is never
    // trusted, and the firmware replaces it on its next start.
    if (!isPlaceholderHostKey(session.hostKeyFingerprint)) return;
    const previousFailure = attempt.safeFailure;
    attempt.safeFailure = HOST_KEY_REPLACEMENT_FAILED;
    // Until Dropbear restarts, the controller still serves the key the session was pinned to.
    const served = session.hostKeyFingerprint;
    const pin = async (key: ScannedHostKey, event: string) => {
      if (isPlaceholderHostKey(session.hostKeyFingerprint)) session.hardwareId = hardwareIdFor(key.fingerprint);
      session.hostKeyFingerprint = key.fingerprint;
      session.hostKeyType = key.label;
      await this.save(session, event);
    };
    const replaced = await replacePlaceholderHostKeys(served, {
      runRoot: (script, limits) => this.sudoRunScript(session.targetHost, served, credential, script, limits),
      fingerprint: (lines) => fingerprintLines(lines.map((line) => `${session.targetHost} ${line}`)),
      scan: () => scanKeysOrNone(session.targetHost),
      sleep: (ms) => new Promise((resolve) => setTimeout(resolve, ms)),
      now: () => Date.now(),
      starting: () => this.updateProgress(session, 15, HOST_KEY_REPLACEMENT_STEP, HOST_KEY_REPLACEMENT_DETAIL),
      created: (key) => pin(key, 'host_key_created'),
    }).catch((error: unknown) => {
      if (error instanceof Error && error.message === HOST_KEY_REPLACEMENT_MISMATCH)
        attempt.safeFailure = error.message;
      throw error;
    });
    if (replaced) {
      await pin(replaced, 'host_key_replaced');
      await this.updateProgress(session, 15, HOST_KEY_REPLACED_STEP, HOST_KEY_REPLACED_DETAIL);
    }
    attempt.safeFailure = previousFailure;
  }

  protected async transferDelivery(
    session: WagoCommissioningSession,
    credential: TemporarySshCredential,
    bundle: RuntimeDeliveryBundle,
    broker: NonNullable<Awaited<ReturnType<PluginContext['getMqttServerConfig']>>>,
    pairingCode: string,
    input: DeliveryInput,
    attempt: DeliveryAttempt,
  ) {
    attempt.credentialsTouched = true;
    attempt.safeFailure =
      'Enrollment or runtime delivery failed. Clean up the retained installation before retrying; previous workloads will not be restored.';
    await this.revokeSessionEnrollment(session);
    await this.operationContext.getStore()?.assertOwned();
    await this.assertCurrentRuntimeBundle(bundle);
    await this.updateProgress(
      session,
      55,
      'Transferring runtime',
      'One locked delivery transfers the runtime and loads its image.',
    );
    const deliveryToken = session.deliveryToken ?? session.dockerProvisionToken ?? randomBytes(16).toString('hex');
    session.deliveryToken = deliveryToken;
    await this.save(session, 'runtime_delivery_started');
    try {
      await this.copyTo(
        session.targetHost,
        session.hostKeyFingerprint,
        credential,
        bundle.path,
        runtimeBundleStageScript(bundle.image, bundle.bytes, bundle.digest, deliveryToken, '', bundle.hardwareProfile),
        (percent) => this.reportTransferProgress(session, percent),
      );
    } finally {
      await this.transferWrites.get(session.id);
    }
    await this.assertCurrentRuntimeBundle(bundle);

    // The enrollment is issued only now, so its 15 minutes start right before the claim. The transfer outlived the
    // earlier clock check, which only stays valid for a moment: check again before creating the credential.
    const clock = await this.confirmControllerClock(session, credential, input, attempt, { keepReport: true });
    await this.revokeSessionEnrollment(session);
    attempt.safeFailure =
      'Application UTC changed or controller clock verification expired before enrollment. No new enrollment credential was issued; retry with fresh install consent.';
    clock.assertFresh();
    attempt.safeFailure =
      'Enrollment or runtime delivery failed. Clean up the retained installation before retrying; previous workloads will not be restored.';
    const enrollment = await this.issueEnrollment(session, broker, pairingCode, bundle.imageId);
    attempt.enrollmentExpiresAt = enrollment.expiresAt;
    await this.updateProgress(session, 75, 'Starting runtime', 'Writing the enrolment and starting the runtime.');
    await this.sudoRunScript(
      session.targetHost,
      session.hostKeyFingerprint,
      credential,
      runtimeBundleDeliveryScript(
        bundle.image,
        enrollment.environment,
        enrollment.caPem,
        deliveryToken,
        '',
        bundle.hardwareProfile,
      ),
      { timeoutMs: 12 * 60_000, maxOutputBytes: 4096 },
    );

    // A release change while SSH was transferring/loading must remain visible;
    // never advance the obsolete installation to automatic enrollment/claim.
    await this.assertCurrentRuntimeBundle(bundle);
  }

  protected async prepareDelivery(
    session: WagoCommissioningSession,
    credential: TemporarySshCredential,
    bundle: RuntimeDeliveryBundle,
    input: DeliveryInput,
    attempt: DeliveryAttempt,
  ) {
    session.state = 'delivering';
    session.failureReason = null;
    await this.updateProgress(
      session,
      10,
      'Verifying controller identity',
      'Checking pinned identity and runtime prerequisites.',
    );
    let inspection: { firmware: string; codesys: string };
    try {
      inspection = await this.inspect(session.targetHost, session.hostKeyFingerprint, credential);
    } catch (error) {
      // Authentication, sudo and connection failures have their own fixed texts; anything else is the read itself.
      attempt.safeFailure = error instanceof WagoSshError ? error.message : CONTROLLER_IDENTITY_UNREADABLE;
      throw error;
    }
    session.codesysState = inspection.codesys;
    const support = controllerSupport(inspection.firmware, session.firmwareBaseline);
    if (support.variant) session.controllerModel = support.variant;
    if (support.reason !== 'supported') {
      attempt.safeFailure = support.message;
      throw new Error(attempt.safeFailure);
    }
    if (bundle.models && !bundle.models.includes(support.variant)) {
      attempt.safeFailure = `The bundled CC100 runtime does not support the ${support.variant}. Update Attraccess to a release whose runtime supports this model.`;
      throw new Error(attempt.safeFailure);
    }
    await this.updateProgress(
      session,
      15,
      'Controller identified',
      `WAGO CC100 ${support.variant} on firmware ${support.firmware}.`,
    );
    await this.replaceFactoryHostKey(session, credential, attempt);
    if (this.managedRuntime) {
      await this.sudoRunScript(
        session.targetHost,
        session.hostKeyFingerprint,
        credential,
        managedProvisionPreflightScript(),
        { timeoutMs: 15000, maxOutputBytes: 4096, managementDiagnostic: true },
      );
    }
    await this.updateProgress(
      session,
      20,
      'Preparing controller',
      'Permanently disabling CODESYS, activating vendor Docker and preparing exclusive onboard IO.',
    );
    attempt.safeFailure =
      'Controller preparation failed. Check staging storage and required tools. CODESYS must be stopped and permanently disabled before IO or runtime startup. Clean up any retained preparation attempt before retrying.';
    await this.assertCurrentRuntimeBundle(bundle);
    await this.prepareController(session, credential, bundle.bytes, bundle.hardwareProfile);
    attempt.safeFailure =
      'Runtime prerequisites failed. Check vendor Docker, exclusive onboard IO, available storage and required firmware tools.';
    await this.sudoRunScript(
      session.targetHost,
      session.hostKeyFingerprint,
      credential,
      runtimeBundlePreflightScript(bundle.bytes, '', bundle.hardwareProfile),
    );
    await this.sudoRunScript(
      session.targetHost,
      session.hostKeyFingerprint,
      credential,
      'set -eu; if test -f /etc/attraccess-wago/install.lock; then (exec 8</etc/attraccess-wago/install.lock; flock -n 8); fi; for path in /etc/attraccess-wago/delivery /var/lib/attraccess-wago-install-transaction /var/lib/attraccess-wago-install-transaction.restored /var/lib/attraccess-wago-install-transaction.cleanup /var/lib/attraccess-wago-install-transaction.accepted-cleanup; do test ! -e "$path"; done',
    );
    await this.confirmControllerClock(session, credential, input, attempt);
  }

  /** Reports the controller's UTC and, with install consent, synchronizes it; enrollment needs a recent result. */
  protected async confirmControllerClock(
    session: WagoCommissioningSession,
    credential: TemporarySshCredential,
    input: DeliveryInput,
    attempt: DeliveryAttempt,
    { keepReport = false } = {},
  ) {
    attempt.safeFailure =
      'Controller UTC inspection or synchronization failed. Enrollment is blocked; retry with fresh install consent and SSH credentials. Check the application UTC clock and the clock tool on the controller. Clock changes are not rolled back by cleanup.';
    const previousReport: WagoCommissioningPreflightReport = JSON.parse(session.platformReport ?? '{}');
    if (!keepReport) delete previousReport.clock;
    session.platformReport = JSON.stringify(previousReport);
    await this.updateProgress(
      session,
      45,
      'Checking controller UTC',
      'Comparing controller UTC with authoritative application UTC before enrollment.',
    );
    const clock = await commissionClock(
      (script, limits) =>
        this.sudoRunScript(session.targetHost, session.hostKeyFingerprint, credential, script, limits),
      input.confirmInstall === true,
      async (clock) => {
        // A second check that finds nothing to do keeps the record of what the first one did.
        if (keepReport && clock.action === 'none' && clock.result === 'within-tolerance') return;
        session.platformReport = JSON.stringify({ ...JSON.parse(session.platformReport ?? '{}'), clock });
        await this.updateProgress(
          session,
          45,
          'Controller UTC',
          `${clock.result}; controller ${clock.controllerUtc}; application ${clock.hostUtc}; skew ${clock.skewSeconds}s; action ${clock.action}.`,
        );
      },
    );
    if (!['within-tolerance', 'synchronized'].includes(clock.result)) throw new Error(attempt.safeFailure);

    return clock;
  }
}
