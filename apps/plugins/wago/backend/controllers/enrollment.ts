/** Enrollment packages: their temporary MQTT login, which expires or is revoked once the controller is claimed. */
import { ConflictException, NotFoundException } from '@nestjs/common';
import type { PluginMqttSubscription } from '@attraccess/plugins-backend-sdk';
import { randomBytes } from 'node:crypto';
import { discoveryTopic } from '../protocol/index';
import type { WagoCore } from './core';
import { isActiveEnrollment, type WagoEnrollment } from './enrollment.entity';
import type { WagoController } from './entity';
import { ENROLLMENT_RETRY_MS, hash, isClaimAcknowledgement, isValidHardwareId } from './model';
import type { WagoSettingsStore } from './settings';
import { subscribeMqtt, type WagoSubscriptions } from './subscriptions';

export class WagoEnrollments {
  private readonly enrollmentExpiryTimers = new Map<number, ReturnType<typeof setTimeout>>();
  private readonly claimAcknowledgementSubscriptions = new Map<number, PluginMqttSubscription>();

  constructor(
    private readonly core: WagoCore,
    private readonly settings: WagoSettingsStore,
    /** The subscriptions follow the enrollments; they are built after this object. */
    private readonly mqtt: () => WagoSubscriptions,
  ) {}

  /** Enrollments that were open when the server stopped still expire. */
  async scheduleExpiries(): Promise<void> {
    const enrollments = await this.core.tables.enrollments.find({ where: { consumedAt: null } });
    for (const enrollment of enrollments) this.scheduleEnrollmentExpiry(enrollment);
  }

  destroy(): void {
    this.claimAcknowledgementSubscriptions.forEach((subscription) => subscription.unsubscribe());
    this.claimAcknowledgementSubscriptions.clear();
    this.enrollmentExpiryTimers.forEach((timer) => clearTimeout(timer));
    this.enrollmentExpiryTimers.clear();
  }

  async createEnrollment(
    hardwareId: string,
    mqttServerId?: number,
    assertOwned: () => Promise<void> = async () => undefined,
  ): Promise<{
    id: number;
    broker: { host: string; port: number; useTls: boolean };
    username: string;
    password: string;
    claimSecret: string;
    expiresAt: string;
  }> {
    const normalizedHardwareId = hardwareId.trim();
    if (!isValidHardwareId(normalizedHardwareId))
      throw new ConflictException('a valid hardware ID without MQTT separators or wildcards is required');
    const selectedServerId = mqttServerId ?? (await this.settings.get()).defaultMqttServerId;
    if (!selectedServerId) throw new ConflictException('select an MQTT server before creating an enrollment package');
    const server = await this.core.context.getMqttServerConfig(selectedServerId);
    if (!server) throw new NotFoundException(`MQTT server ${selectedServerId} not found`);
    const claimSecret = randomBytes(24).toString('base64url');
    const identity = `wago-enrollment-${randomBytes(8).toString('hex')}`;
    const expiresAt = new Date(Date.now() + 15 * 60_000).toISOString();

    // Persist the broker identity before its external creation so expiry recovery can revoke an
    // ambiguous provision result if coordinator ownership disappears mid-request.
    await assertOwned();
    const enrollment = await this.core.tables.enrollments.insert({
      mqttServerId: selectedServerId,
      hardwareId: normalizedHardwareId,
      secretHash: hash(claimSecret),
      identity,
      createdAt: new Date().toISOString(),
      expiresAt,
    });
    this.scheduleEnrollmentExpiry(enrollment);
    await assertOwned();
    const provisionedCredential = await this.core.context.getMqttCredentialProvisioning().provision({
      mqttServerId: selectedServerId,
      identity,
      username: identity,
      vhost: '/',
      topicPolicy: {
        publish: [discoveryTopic(normalizedHardwareId), `${discoveryTopic(normalizedHardwareId)}/claim/ack`],
        subscribe: [`${discoveryTopic(normalizedHardwareId)}/claim`],
      },
    });
    if (!('password' in provisionedCredential)) {
      await assertOwned();
      const timer = this.enrollmentExpiryTimers.get(enrollment.id);
      if (timer) clearTimeout(timer);
      this.enrollmentExpiryTimers.delete(enrollment.id);
      await this.core.tables.enrollments.delete({ id: enrollment.id });
      throw new ConflictException(
        `This MQTT server cannot create credentials: ${provisionedCredential.instructions.join(' ')}`,
      );
    }
    await assertOwned();
    await this.mqtt()
      .refresh()
      .catch((error) => {
        this.core.context.logger.warn(`Could not refresh WAGO MQTT subscriptions after enrollment: ${String(error)}`);
        this.mqtt().scheduleRetry();
      });
    return {
      id: enrollment.id,
      broker: { host: server.host, port: server.port, useTls: server.useTls },
      username: provisionedCredential.username,
      password: provisionedCredential.password,
      claimSecret,
      expiresAt,
    };
  }

  /** Server-side commissioning revokes the enrollment it created without exposing credentials to a browser. */
  async revokeEnrollmentById(id: number, assertOwned: () => Promise<void> = async () => undefined): Promise<void> {
    const enrollment = await this.core.tables.enrollments.get(id);
    // Expiry limits enrollment use but does not revoke the provisioned broker credential.
    if (enrollment && !enrollment.consumedAt) await this.revokeEnrollment(enrollment, assertOwned);
  }

  activeEnrollments(): Promise<WagoEnrollment[]> {
    return this.core.tables.enrollments.find({
      where: { consumedAt: null, revokedAt: null, expiresAt: { gt: new Date().toISOString() } },
    });
  }

  async validEnrollment(secret: string, serverId: number, hardwareId: string): Promise<WagoEnrollment | null> {
    const enrollment = await this.core.tables.enrollments.findOne({
      where: { secretHash: hash(secret), mqttServerId: serverId, hardwareId },
    });
    return enrollment && isActiveEnrollment(enrollment) ? enrollment : null;
  }

  async activeEnrollment(id: number | null): Promise<WagoEnrollment | null> {
    if (!id) return null;
    const enrollment = await this.core.tables.enrollments.get(id);
    return enrollment && isActiveEnrollment(enrollment) ? enrollment : null;
  }

  async watchClaimAcknowledgement(
    prepared: {
      controller: WagoController;
      enrollment: WagoEnrollment;
      mqttServerId: number;
      credentialDelivered?: boolean;
    },
    acknowledgementToken: string,
  ): Promise<void> {
    const topic = `${discoveryTopic(prepared.controller.hardwareId)}/claim/ack`;
    const subscription = await subscribeMqtt(this.core.context, prepared.mqttServerId, topic, async (message) => {
      if (!isClaimAcknowledgement(message.payload, acknowledgementToken)) return;
      prepared.credentialDelivered = true;
      this.clearClaimAcknowledgement(prepared.enrollment.id);
      try {
        await this.revokeEnrollment(prepared.enrollment);
      } catch (error) {
        this.core.context.logger.warn(
          `Could not revoke acknowledged WAGO enrollment ${prepared.enrollment.id}: ${String(error)}`,
        );
      }
    });
    this.claimAcknowledgementSubscriptions.set(prepared.enrollment.id, subscription);
  }

  clearClaimAcknowledgement(enrollmentId: number): void {
    this.claimAcknowledgementSubscriptions.get(enrollmentId)?.unsubscribe();
    this.claimAcknowledgementSubscriptions.delete(enrollmentId);
  }

  private async revokeEnrollment(
    enrollment: WagoEnrollment,
    assertOwned: () => Promise<void> = async () => undefined,
  ): Promise<void> {
    if (!enrollment.revokedAt) {
      await assertOwned();
      const manual = await this.core.context.getMqttCredentialProvisioning().revoke({
        mqttServerId: enrollment.mqttServerId,
        identity: enrollment.identity,
        username: enrollment.identity,
        vhost: '/',
      });
      if (manual)
        throw new ConflictException(`Manual credential revocation is required: ${manual.instructions.join(' ')}`);
      await assertOwned();
      enrollment.revokedAt = new Date().toISOString();
      await this.core.tables.enrollments.update({ id: enrollment.id }, { revokedAt: enrollment.revokedAt });
    }
    await assertOwned();
    enrollment.consumedAt = new Date().toISOString();
    await this.core.tables.enrollments.update({ id: enrollment.id }, { consumedAt: enrollment.consumedAt });
    const timer = this.enrollmentExpiryTimers.get(enrollment.id);
    if (timer) clearTimeout(timer);
    this.enrollmentExpiryTimers.delete(enrollment.id);
    this.clearClaimAcknowledgement(enrollment.id);
  }

  private scheduleEnrollmentExpiry(
    enrollment: WagoEnrollment,
    delay = Date.parse(enrollment.expiresAt) - Date.now(),
  ): void {
    if (enrollment.consumedAt) return;
    const existing = this.enrollmentExpiryTimers.get(enrollment.id);
    if (existing) clearTimeout(existing);
    this.enrollmentExpiryTimers.set(
      enrollment.id,
      setTimeout(
        () => {
          this.enrollmentExpiryTimers.delete(enrollment.id);
          if (this.core.destroyed) return;
          void this.revokeEnrollment(enrollment)
            .then(() => this.mqtt().refresh())
            .catch((error) => {
              this.core.context.logger.warn(
                `Could not revoke expired WAGO enrollment ${enrollment.id}: ${String(error)}`,
              );
              if (!enrollment.consumedAt) this.scheduleEnrollmentExpiry(enrollment, ENROLLMENT_RETRY_MS);
              this.mqtt().scheduleRetry();
            });
        },
        Math.max(0, delay),
      ),
    );
  }
}
