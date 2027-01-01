import { WagoController } from './entity';

import { ConflictException, NotFoundException } from '@nestjs/common';

import { randomUUID, randomBytes } from 'node:crypto';

import {
  CONFIGURATION_PROTOCOL_VERSION,
  commandTopic,
  configurationDesiredTopic,
  configurationReportedTopic,
  normalizeOperationalPrefix,
  discoveryTopic,
} from '../protocol/index';

import { WagoEnrollment } from './enrollment.entity';

import { mayHaveBeenSent, type PluginStoragePatch } from '@attraccess/plugins-backend-sdk';

import { WagoControllerBusyError, type WagoRemovalOptions, type WagoRemovalInfo } from './model';

import {
  controllerCredentialServerId,
  controllerMqttIdentity,
  manualRemovalCredentials,
  manualRevocationConfirmed,
  manualRevocationConflict,
} from './removal';

import { hash, isValidHardwareId } from './model';

import { WagoRevisions } from '../configuration/revisions';

const UNFINISHED_CREDENTIAL =
  'Remove the controller registration to revoke its unfinished permanent credential before claiming again.';

export abstract class WagoControllerEnrollment extends WagoRevisions {
  protected async restoreUnclaimedControllerWhileLocked(
    {
      controller,
      mqttServerId,
      identity,
      previousController,
    }: {
      controller: WagoController;
      mqttServerId: number;
      identity: string;
      previousController: Pick<WagoController, 'trustState' | 'name' | 'mqttServerId' | 'updatedAt'>;
    },
    assertOwned: () => Promise<void> = async () => undefined,
  ): Promise<void> {
    await assertOwned();
    // Another claim that took over the controller owns the broker identity now: revoking it or resetting the row
    // would undo that claim. Only the claim whose credential epoch the row still carries rolls back.
    const epoch = controller.credentialEpoch;
    if (!epoch || (await this.claimTakenOver(controller, epoch))) return;
    const manual = await this.context
      .getMqttCredentialProvisioning()
      .revoke({ mqttServerId, identity, username: identity, vhost: '/' });
    if (manual) throw new ConflictException('Manual permanent credential revocation is required.');
    await assertOwned();
    controller.credentialMqttServerId = null;
    controller.credentialEpoch = null;
    Object.assign(controller, previousController);
    await assertOwned();
    await this.controllers
      .update(
        { id: controller.id, credentialEpoch: epoch },
        { credentialMqttServerId: null, credentialEpoch: null, ...previousController },
      )
      .catch((rollbackError) => {
        this.context.logger.warn(
          `Could not restore WAGO controller ${controller.id} after claim failure: ${String(rollbackError)}`,
        );
      });
  }

  /**
   * Whether another claim owns the broker identity now. When the row is gone (removed while this claim ran), the
   * identity this claim provisioned is still revoked, unless a new registration of the hardware already carries a
   * claim of its own.
   */
  private async claimTakenOver(controller: WagoController, epoch: string): Promise<boolean> {
    const current = await this.controllers.get(controller.id);
    if (current) return current.credentialEpoch !== epoch;
    const reclaimed = await this.controllers.count({
      hardwareId: controller.hardwareId,
      credentialEpoch: { isNull: false },
    });
    return reclaimed > 0;
  }

  protected async restoreUnclaimedController(
    {
      controller,
      mqttServerId,
      identity,
      previousController,
    }: {
      controller: WagoController;
      mqttServerId: number;
      identity: string;
      previousController: Pick<WagoController, 'trustState' | 'name' | 'mqttServerId' | 'updatedAt'>;
    },
    assertOwned: () => Promise<void> = async () => undefined,
  ): Promise<void> {
    await this.withClaimConfigurationLock(() =>
      this.restoreUnclaimedControllerWhileLocked(
        {
          controller,
          mqttServerId,
          identity,
          previousController,
        },
        assertOwned,
      ),
    );
  }

  /**
   * Writes claim fields of a controller that is still untrusted and still carries `credentialEpoch` (the epoch this
   * claim read, or the one it wrote). A controller claimed meanwhile, or taken over by a concurrent claim on another
   * instance, is a conflict; the caller then owns nothing to roll back.
   */
  private async requireUnclaimedUpdate(
    id: number,
    credentialEpoch: string | null,
    patch: PluginStoragePatch<WagoController>,
  ): Promise<void> {
    if (!(await this.controllers.update({ id, trustState: 'untrusted', credentialEpoch }, patch)))
      throw new ConflictException('controller has already been claimed');
  }

  protected async prepareClaim(
    id: number,
    name: string,
    verifier: string,
    mqttServerId?: number,
    assertOwned: () => Promise<void> = async () => undefined,
  ): Promise<{
    controller: WagoController;
    enrollment: WagoEnrollment;
    mqttServerId: number;
    credential: { username: string; password: string };
    configuration: { protocolVersion: number; namespace: string; desiredTopic: string; reportedTopic: string };
    identity: string;
    previousController: Pick<WagoController, 'trustState' | 'name' | 'mqttServerId' | 'updatedAt'>;
    credentialDelivered: boolean;
  }> {
    const controller = await this.controllers.get(id);
    if (!controller) throw new NotFoundException(`WAGO controller ${id} not found`);
    if (controller.trustState === 'claimed') throw new ConflictException('controller has already been claimed');
    if (!name.trim()) throw new ConflictException('a controller name is required');
    if (!this.matchesVerifier(controller, verifier))
      throw new ConflictException('physical pairing code or fingerprint does not match the controller');
    if (controller.compatibilityError) throw new ConflictException(controller.compatibilityError);
    const selectedServerId = mqttServerId ?? controller.mqttServerId;
    if (!selectedServerId) throw new ConflictException('select an MQTT server before claiming this controller');
    if (selectedServerId !== controller.mqttServerId)
      throw new ConflictException('claim the controller on the MQTT server used for its enrollment package');
    if (!(await this.context.getMqttServerConfig(selectedServerId)))
      throw new NotFoundException(`MQTT server ${selectedServerId} not found`);
    const enrollment = await this.activeEnrollment(controller.enrollmentId);
    if (!enrollment)
      throw new ConflictException(
        'the controller enrollment package has expired or was already consumed; create a new one',
      );

    const identity = `wago-controller-${controller.hardwareId}`;
    const settings = await this.getSettings();
    const namespace = normalizeOperationalPrefix(settings.operationalPrefix);
    if (controller.credentialMqttServerId) throw new ConflictException(UNFINISHED_CREDENTIAL);
    // Persist the exact broker before provisioning. Discovery may later update
    // mqttServerId; removal must still revoke this identity on its original broker.
    await assertOwned();
    const readEpoch = controller.credentialEpoch;
    controller.credentialMqttServerId = selectedServerId;
    controller.credentialEpoch = randomUUID();
    await this.requireUnclaimedUpdate(controller.id, readEpoch, {
      credentialMqttServerId: controller.credentialMqttServerId,
      credentialEpoch: controller.credentialEpoch,
    });
    await assertOwned();
    const credential = await this.context.getMqttCredentialProvisioning().provision({
      mqttServerId: selectedServerId,
      identity,
      username: identity,
      vhost: '/',
      topicPolicy: {
        publish: [`${namespace}/v${CONFIGURATION_PROTOCOL_VERSION}/controllers/${controller.hardwareId}/#`],
        subscribe: [
          configurationDesiredTopic(namespace, controller.hardwareId),
          commandTopic(namespace, controller.hardwareId),
          `${namespace}/v${CONFIGURATION_PROTOCOL_VERSION}/controllers/${controller.hardwareId}/credentials/rotate`,
        ],
      },
    });
    await assertOwned();
    if (!('password' in credential)) throw new ConflictException('Manual credential provisioning is required');
    const previousController = {
      trustState: controller.trustState,
      name: controller.name,
      mqttServerId: controller.mqttServerId,
      updatedAt: controller.updatedAt,
    };
    try {
      // Persist the claimed state before delivery so post-delivery failures cannot revoke its credentials.
      await assertOwned();
      controller.trustState = 'claimed';
      controller.name = name.trim();
      controller.mqttServerId = selectedServerId;
      controller.updatedAt = new Date().toISOString();
      await this.requireUnclaimedUpdate(controller.id, controller.credentialEpoch, {
        trustState: 'claimed',
        name: controller.name,
        mqttServerId: controller.mqttServerId,
        updatedAt: controller.updatedAt,
      });
      return {
        controller,
        enrollment,
        mqttServerId: selectedServerId,
        credential,
        configuration: {
          protocolVersion: CONFIGURATION_PROTOCOL_VERSION,
          namespace,
          desiredTopic: configurationDesiredTopic(namespace, controller.hardwareId),
          reportedTopic: configurationReportedTopic(namespace, controller.hardwareId),
        },
        identity,
        previousController,
        credentialDelivered: false,
      };
    } catch (error) {
      await this.restoreUnclaimedControllerWhileLocked(
        {
          controller,
          mqttServerId: selectedServerId,
          identity,
          previousController,
        },
        assertOwned,
      );
      throw error;
    }
  }

  /**
   * Makes a controller that was erased an unregistered one again; its device, name and configuration stay. Its permanent
   * broker login is void and revoked. False when one cannot be revoked now: it is kept and revoked with the next
   * attempt, or before the controller is removed.
   */
  async releaseRegistration(id: number, assertOwned: () => Promise<void> = async () => undefined): Promise<boolean> {
    const controller = await this.controllers.get(id);
    if (!controller) return true;
    const mqttServerId = controllerCredentialServerId(controller);
    await assertOwned();
    if (mqttServerId)
      await this.storage.mqttCredentialRetirements.upsert(
        { controllerId: id, mqttServerId },
        { conflictOn: ['controllerId', 'mqttServerId'], update: [] },
      );
    await this.controllers.update(
      { id },
      { trustState: 'untrusted', credentialMqttServerId: null, credentialEpoch: null },
    );
    this.controllersChanged();
    return this.revokeRetiredLogins(controller, assertOwned);
  }

  /** Only for a controller without a current login: another server entry may lead to the broker that one is on. */
  private async revokeRetiredLogins(
    { id, hardwareId }: Pick<WagoController, 'id' | 'hardwareId'>,
    assertOwned: () => Promise<void>,
  ): Promise<boolean> {
    const identity = controllerMqttIdentity(hardwareId);
    const retirements = this.storage.mqttCredentialRetirements;
    for (const { mqttServerId } of await retirements.find({ where: { controllerId: id } })) {
      await assertOwned();
      const revoked = await this.context
        .getMqttCredentialProvisioning()
        .revoke({ mqttServerId, identity, username: identity, vhost: '/' })
        .then(
          (manual) => !manual,
          () => false,
        );
      // Without the server there is nothing left to revoke.
      if (revoked || !(await this.context.getMqttServerConfig(mqttServerId).then(Boolean, () => true)))
        await retirements.delete({ controllerId: id, mqttServerId });
    }
    return !(await retirements.count({ controllerId: id }));
  }

  /** Refused as busy instead of queueing behind another claim or a removal. */
  async claim(
    id: number,
    name: string,
    verifier: string,
    mqttServerId?: number,
    assertOwned: () => Promise<void> = async () => undefined,
  ): Promise<WagoController> {
    if (this.claimLocks.has(id))
      throw new WagoControllerBusyError('Another controller operation is active. Retry after it finishes.');
    return this.withClaimLock(id, async () => {
      const prepared = await this.withClaimConfigurationLock(() =>
        this.prepareClaim(id, name, verifier, mqttServerId, assertOwned),
      );
      let rolledBack = false;
      try {
        const acknowledgementToken = randomBytes(24).toString('base64url');
        await assertOwned();
        await this.watchClaimAcknowledgement(prepared, acknowledgementToken);
        await assertOwned();
        try {
          await this.context.mqtt.publish(
            prepared.mqttServerId,
            `${discoveryTopic(prepared.controller.hardwareId)}/claim`,
            JSON.stringify({
              username: prepared.credential.username,
              password: prepared.credential.password,
              configuration: prepared.configuration,
              // The runtime stores it with the credentials; without it, it never offers credential rotation.
              credentialEpoch: prepared.controller.credentialEpoch,
              acknowledgementToken,
            }),
            { qos: 1 },
          );
        } catch (error) {
          // The broker may still hand it to the controller: a credential that may be in use is never revoked.
          if (mayHaveBeenSent(error)) prepared.credentialDelivered = true;
          throw error;
        }
        prepared.credentialDelivered = true;
        // The login an earlier registration had on this server is the current one again.
        await this.storage.mqttCredentialRetirements.delete({ controllerId: id, mqttServerId: prepared.mqttServerId });
        await assertOwned();
        await this.context.mqtt.publish(prepared.mqttServerId, discoveryTopic(prepared.controller.hardwareId), '', {
          qos: 1,
          retain: true,
        });
        return prepared.controller;
      } catch (error) {
        this.clearClaimAcknowledgement(prepared.enrollment.id);
        if (!prepared.credentialDelivered) {
          await this.restoreUnclaimedController(prepared, assertOwned);
          rolledBack = true;
        }
        throw error;
      } finally {
        // The refresh covers every broker, and an unreachable one delays it: it must not use up the short time an
        // claim may hold its controller, nor repeat after each attempt that changed nothing.
        void (rolledBack || this.refreshSubscriptionsAfter('claim'));
      }
    });
  }

  /** The broker credentials a removal would have to revoke by hand, so the dialog can ask first. No secrets. */
  async removalInfo(id: number): Promise<WagoRemovalInfo> {
    const controller = await this.controllers.get(id);
    if (!controller) throw new NotFoundException(`WAGO controller ${id} not found`);
    const credentials = await manualRemovalCredentials(
      this.storage,
      this.context.getMqttCredentialProvisioning(),
      controller,
    );
    return { manualRevocationRequired: credentials.length > 0, credentials };
  }

  /** Fails with the manual-revocation conflict before anything is touched, unless each credential was confirmed. */
  async assertRemovableWithoutManualRevocation(id: number, options: WagoRemovalOptions = {}): Promise<void> {
    const unconfirmed = (await this.removalInfo(id)).credentials.filter(
      (credential) => !manualRevocationConfirmed(options, credential),
    );
    if (unconfirmed.length) throw manualRevocationConflict(unconfirmed);
  }

  /** Revokes the controller's access before removing all of its local state. */
  async remove(
    id: number,
    assertOwned: () => Promise<void> = async () => undefined,
    options: WagoRemovalOptions = {},
  ): Promise<string> {
    return this.withClaimLock(id, () =>
      this.withClaimConfigurationLock(async () => {
        const controller = await this.controllers.get(id);
        if (!controller) throw new NotFoundException(`WAGO controller ${id} not found`);
        // Again under the claim lock, before the first revoke: a provider that went away since the caller's check, or
        // a new session enrollment, stops here with nothing revoked or deleted.
        await this.assertRemovableWithoutManualRevocation(id, options);

        const credentialServerId = controllerCredentialServerId(controller);
        if (credentialServerId) {
          const identity = controllerMqttIdentity(controller.hardwareId);
          await assertOwned();
          const manual = await this.context.getMqttCredentialProvisioning().revoke({
            mqttServerId: credentialServerId,
            identity,
            username: identity,
            vhost: '/',
          });
          // Only the operator's explicit confirmation of this credential accepts manual instructions as done.
          if (manual && !manualRevocationConfirmed(options, { mqttServerId: credentialServerId, username: identity }))
            throw new ConflictException(`Manual credential revocation is required: ${manual.instructions.join(' ')}`);
        }

        if (controller.enrollmentId) await this.revokeEnrollmentById(controller.enrollmentId, assertOwned, options);
        await assertOwned();
        // One atomic unit: no half-removed controller, and the declared cascades clear its other rows.
        await this.context.persistence.transaction(async (scope) => {
          await this.drafts.delete({ controllerId: id }, { scope });
          await this.revisions.delete({ controllerId: id }, { scope });
          await this.controllers.delete({ id }, { scope });
        });
        this.configurationReportQueues.delete(id);
        this.controllersChanged();
        await this.refreshSubscriptionsAfter('controller removal');
        return controller.hardwareId;
      }),
    );
  }

  /** Server-side commissioning revokes the enrollment it created without exposing credentials to a browser. */
  async revokeEnrollmentById(
    id: number,
    assertOwned: () => Promise<void> = async () => undefined,
    options: WagoRemovalOptions = {},
  ): Promise<void> {
    const enrollment = await this.enrollments.get(id);
    // Expiry limits enrollment use but does not revoke the provisioned broker credential.
    if (enrollment && !enrollment.consumedAt) await this.revokeEnrollment(enrollment, assertOwned, options);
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
    const selectedServerId = mqttServerId ?? (await this.getSettings()).defaultMqttServerId;
    if (!selectedServerId) throw new ConflictException('select an MQTT server before creating an enrollment package');
    const server = await this.context.getMqttServerConfig(selectedServerId);
    if (!server) throw new NotFoundException(`MQTT server ${selectedServerId} not found`);
    const claimSecret = randomBytes(24).toString('base64url');
    const identity = `wago-enrollment-${randomBytes(8).toString('hex')}`;
    const expiresAt = new Date(Date.now() + 15 * 60_000).toISOString();

    // Persist the broker identity before its external creation so expiry recovery can revoke an
    // ambiguous provision result if coordinator ownership disappears mid-request.
    await assertOwned();
    const enrollment = await this.enrollments.insert({
      mqttServerId: selectedServerId,
      hardwareId: normalizedHardwareId,
      secretHash: hash(claimSecret),
      identity,
      createdAt: new Date().toISOString(),
      expiresAt,
    });
    this.scheduleEnrollmentExpiry(enrollment);
    await assertOwned();
    const provisionedCredential = await this.context.getMqttCredentialProvisioning().provision({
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
      await this.enrollments.delete({ id: enrollment.id });
      throw new ConflictException(
        `This MQTT server cannot create credentials: ${provisionedCredential.instructions.join(' ')}`,
      );
    }
    await assertOwned();
    await this.subscribeConfiguredServers().catch((error) => {
      this.context.logger.warn(`Could not refresh WAGO MQTT subscriptions after enrollment: ${String(error)}`);
      this.scheduleSubscriptionRetry();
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
}
