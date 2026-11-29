import { ConflictException, NotFoundException } from '@nestjs/common';
import type { PluginContext } from '@attraccess/plugins-backend-sdk';
import { runtimeEnrollmentRedeliveryScript } from '../../runtime/delivery';
import { auditCommissioning, type CommissioningPrincipal } from '../audit';
import { requireDeliveryCredentials, type CommissioningSessionResponse, type DeliveryInput } from '../model';
import { WagoCommissioningProgress } from '../sessions/lifecycle';
import { type WagoCommissioningSession } from '../sessions/session.entity';
import { commissionClock } from './clock';
import { assertCommissioningBroker } from './preflight';

type CommissioningBroker = NonNullable<Awaited<ReturnType<PluginContext['getMqttServerConfig']>>>;

/** What a fresh enrollment hands the runtime; `environment` holds the single-use secrets. */
export interface IssuedEnrollment {
  expiresAt: string;
  environment: string;
  caPem: string | undefined;
}

/** Shown when the server's runtime release is no longer the one installed on the controller. */
const RESTART_RELEASE_CHANGED =
  'The runtime release changed after this controller was installed. Enrolment was not restarted; clean up the installation and start the commissioning again.';

/** A session still waiting for its controller although its enrollment can no longer be used. */
export function enrollmentExpired(session: WagoCommissioningSession, now = Date.now()): boolean {
  return (
    session.state === 'awaiting_discovery' &&
    (!session.enrollmentExpiresAt || Date.parse(session.enrollmentExpiresAt) <= now)
  );
}

export abstract class WagoCommissioningEnrollment extends WagoCommissioningProgress {
  /**
   * Creates the session's enrollment. Callers do this as late as possible, once the runtime image is on the
   * controller, because the credential only lives for 15 minutes.
   */
  protected async issueEnrollment(
    session: WagoCommissioningSession,
    broker: CommissioningBroker,
    pairingCode: string,
    runtimeImageId: string | undefined,
  ): Promise<IssuedEnrollment> {
    const enrollment = await this.wago.createEnrollment(
      session.hardwareId,
      session.mqttServerId,
      undefined,
      this.operationContext.getStore()?.assertOwned,
    );
    session.enrollmentId = enrollment.id;
    await this.save(session, 'enrollment_created');
    if (!enrollment.password) throw new Error('Restricted credential unavailable');
    // Re-resolve trust settings supplied by the host, never infer them from the enrollment DTO.
    const currentBroker = await this.context.getMqttServerConfig(session.mqttServerId);
    if (!currentBroker) throw new Error('Broker unavailable');
    assertCommissioningBroker(currentBroker);
    if (JSON.stringify(currentBroker) !== JSON.stringify(broker)) throw new Error('Broker changed during delivery');
    const environment = [
      ...(runtimeImageId ? [`WAGO_RUNTIME_IMAGE_ID=${runtimeImageId}`] : []),
      `WAGO_HARDWARE_ID=${session.hardwareId}`,
      `WAGO_MQTT_URL=${broker.useTls ? 'mqtts' : 'mqtt'}://${broker.host}:${broker.port}`,
      `WAGO_MQTT_USERNAME=${enrollment.username}`,
      `WAGO_MQTT_PASSWORD=${enrollment.password}`,
      `WAGO_ENROLLMENT_SECRET=${enrollment.claimSecret}`,
      `WAGO_PAIRING_CODE=${pairingCode}`,
      ...(broker.useTls && broker.tlsInsecure ? ['WAGO_MQTT_TLS_INSECURE=true'] : []),
      ...(broker.useTls && broker.tlsServername ? [`WAGO_MQTT_TLS_SERVERNAME=${broker.tlsServername}`] : []),
      ...(broker.useTls && !broker.tlsInsecure && broker.caCert
        ? ['NODE_EXTRA_CA_CERTS=/var/lib/attraccess-wago/mqtt-ca.pem']
        : []),
    ];
    if (environment.some((line) => /[\r\n\0]/.test(line))) throw new Error('Invalid environment value');
    return {
      expiresAt: enrollment.expiresAt,
      environment: environment.join('\n'),
      caPem: broker.useTls && !broker.tlsInsecure ? broker.caCert : undefined,
    };
  }

  /** Issues a new enrollment for a delivered runtime whose previous one expired, and hands it to that runtime. */
  async restartEnrollment(
    id: number,
    input: DeliveryInput,
    principal: CommissioningPrincipal | null = null,
  ): Promise<CommissioningSessionResponse> {
    const supplied = requireDeliveryCredentials(input);
    return auditCommissioning(
      this.context,
      principal,
      id,
      'install',
      () =>
        this.withControllerLock(id, () =>
          this.withDeliveryLock(id, async () => {
            const session = await this.sessions.get(id);
            if (!session) throw new NotFoundException('commissioning session not found');
            if (!enrollmentExpired(session) || !session.deliveryToken)
              throw new ConflictException('Only a delivered runtime with an expired enrolment can be enrolled again.');
            const broker = await this.context.getMqttServerConfig(session.mqttServerId);
            if (!broker) throw new ConflictException('MQTT server not found');
            assertCommissioningBroker(broker);
            const pairingCode = this.decryptVerifier(session);
            const release = await this.installedRuntimeRelease(session);
            const recoveryPassword = await this.managedRuntime?.commissioningRecoveryPassword?.(session);
            const credential = recoveryPassword ? { username: 'root', password: recoveryPassword } : supplied;
            try {
              const clock = await commissionClock(
                (script, limits) =>
                  this.sudoRunScript(session.targetHost, session.hostKeyFingerprint, credential, script, limits),
                input.confirmInstall === true,
                async () => undefined,
              );
              if (!['within-tolerance', 'synchronized'].includes(clock.result))
                throw new ConflictException('Controller UTC could not be confirmed. Enrolment was not restarted.');
              await this.revokeSessionEnrollment(session);
              clock.assertFresh();
              const enrollment = await this.issueEnrollment(session, broker, pairingCode, release.imageId);
              await this.sudoRunScript(
                session.targetHost,
                session.hostKeyFingerprint,
                credential,
                runtimeEnrollmentRedeliveryScript(
                  enrollment.environment,
                  enrollment.caPem,
                  session.deliveryToken,
                  release.imageId,
                  '',
                  release.manifest.hardware.profile,
                ),
                { timeoutMs: 12 * 60_000, maxOutputBytes: 4096 },
              );
              session.enrollmentExpiresAt = enrollment.expiresAt;
              session.failureReason = null;
              session.progressStep = 'Waiting for controller connection';
              session.progressDetail =
                'A new enrolment was delivered. Waiting for the controller to connect and complete its automatic claim.';
              return this.toResponse(await this.save(session, 'enrollment_restarted'));
            } catch (error) {
              // The session keeps waiting without a usable enrollment, so the same action stays available.
              await this.revokeSessionEnrollment(session);
              session.failureReason =
                'Starting enrolment again failed. Check controller access and the broker, then retry.';
              await this.save(session, 'enrollment_restart_failed');
              if (error instanceof ConflictException) throw error;
              return this.toResponse(session);
            }
          }),
        ),
      (result) => result.failureReason === null,
    );
  }

  /**
   * The release delivered to this session, read without extracting its bundle. The runtime restarts the image it
   * already loaded, so a server release that changed since delivery would make it report an image that is not running.
   */
  private async installedRuntimeRelease(session: WagoCommissioningSession) {
    if (!this.artifacts) throw new ConflictException('Bundled CC100 runtime is unavailable.');
    const release = await this.artifacts.current();
    if (!release || !session.runtimeArtifactDigest || release.digest !== session.runtimeArtifactDigest)
      throw new ConflictException(RESTART_RELEASE_CHANGED);
    return release;
  }
}
