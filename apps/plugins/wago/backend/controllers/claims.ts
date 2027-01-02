/** Claiming a controller, its permanent MQTT login, and removing the controller. */
import { ConflictException, NotFoundException } from '@nestjs/common';
import { mayHaveBeenSent, type PluginStoragePatch } from '@attraccess/plugins-backend-sdk';
import { randomUUID, randomBytes } from 'node:crypto';
import type { WagoPublications } from '../configuration/revisions';
import {
  CONFIGURATION_PROTOCOL_VERSION,
  commandTopic,
  configurationDesiredTopic,
  configurationReportedTopic,
  discoveryTopic,
  normalizeOperationalPrefix,
} from '../protocol/index';
import { KeyedLock, type WagoCore } from './core';
import { sharesCredentialDestination } from './credential-destination';
import type { WagoEnrollments } from './enrollment';
import type { WagoEnrollment } from './enrollment.entity';
import type { WagoController } from './entity';
import { hash, safeEqual, WagoControllerBusyError } from './model';
import { controllerCredentialServerId, controllerMqttIdentity } from './removal';
import type { WagoSettingsStore } from './settings';
import type { WagoSubscriptions } from './subscriptions';

const UNFINISHED_CREDENTIAL =
  'Remove the controller registration to revoke its unfinished permanent credential before claiming again.';

export class WagoClaims {
  /** One claim or removal of a controller at a time. */
  private readonly locks = new KeyedLock();

  constructor(
    private readonly core: WagoCore,
    private readonly settings: WagoSettingsStore,
    private readonly enrollments: WagoEnrollments,
    private readonly publications: WagoPublications,
    private readonly claimConfiguration: KeyedLock,
    /** The subscriptions follow the claims; they are built after this object. */
    private readonly mqtt: () => WagoSubscriptions,
  ) {}

  /** Refused as busy instead of queueing behind another claim or a removal. */
  async claim(
    id: number,
    name: string,
    verifier: string,
    mqttServerId?: number,
    assertOwned: () => Promise<void> = async () => undefined,
  ): Promise<WagoController> {
    if (this.locks.has(id))
      throw new WagoControllerBusyError('Another controller operation is active. Retry after it finishes.');
    return this.locks.run(id, async () => {
      const prepared = await this.claimConfiguration.run(0, () =>
        this.prepareClaim(id, name, verifier, mqttServerId, assertOwned),
      );
      let rolledBack = false;
      try {
        await this.clearLeftConfiguration(prepared);
        const acknowledgementToken = randomBytes(24).toString('base64url');
        await assertOwned();
        await this.enrollments.watchClaimAcknowledgement(prepared, acknowledgementToken);
        await assertOwned();
        try {
          await this.core.context.mqtt.publish(
            prepared.mqttServerId,
            `${discoveryTopic(prepared.controller.hardwareId)}/claim`,
            JSON.stringify({
              username: prepared.credential.username,
              password: prepared.credential.password,
              configuration: prepared.configuration,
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
        await this.core.tables.mqttCredentialRetirements.delete({
          controllerId: id,
          mqttServerId: prepared.mqttServerId,
        });
        await assertOwned();
        await this.core.context.mqtt.publish(
          prepared.mqttServerId,
          discoveryTopic(prepared.controller.hardwareId),
          '',
          {
            qos: 1,
            retain: true,
          },
        );
        return prepared.controller;
      } catch (error) {
        this.enrollments.clearClaimAcknowledgement(prepared.enrollment.id);
        if (!prepared.credentialDelivered) {
          await this.restoreUnclaimedController(prepared, assertOwned);
          rolledBack = true;
        }
        throw error;
      } finally {
        // The refresh covers every broker, and an unreachable one delays it: it must not use up the short time an
        // claim may hold its controller, nor repeat after each attempt that changed nothing.
        void (rolledBack || this.mqtt().refreshAfter('claim'));
      }
    });
  }

  /**
   * Makes a controller that was erased an unregistered one again; its device, name and configuration stay. Its permanent
   * broker login is void and revoked. False when one cannot be revoked now: it is kept and revoked with the next
   * attempt, or before the controller is removed.
   */
  async releaseRegistration(id: number, assertOwned: () => Promise<void> = async () => undefined): Promise<boolean> {
    const controller = await this.core.tables.controllers.get(id);
    if (!controller) return true;
    const mqttServerId = controllerCredentialServerId(controller);
    await assertOwned();
    if (mqttServerId)
      await this.core.tables.mqttCredentialRetirements.upsert(
        { controllerId: id, mqttServerId },
        { conflictOn: ['controllerId', 'mqttServerId'], update: [] },
      );
    await this.core.tables.controllers.update(
      { id },
      { trustState: 'untrusted', credentialMqttServerId: null, credentialEpoch: null },
    );
    this.core.controllersChanged();
    return this.revokeRetiredLogins(controller, assertOwned);
  }

  /**
   * Deletes the login the controller had on a server it no longer uses. It is remembered as a leftover while that does
   * not work. A server entry that reaches the same broker as the current one shares its login, which stays.
   */
  async retireLogin(controllerId: number, mqttServerId: number): Promise<void> {
    const controller = await this.core.tables.controllers.get(controllerId);
    if (!controller?.mqttServerId) return;
    const retirements = this.core.tables.mqttCredentialRetirements;
    await retirements.upsert(
      { controllerId, mqttServerId },
      { conflictOn: ['controllerId', 'mqttServerId'], update: [] },
    );
    const [previous, current] = await Promise.all(
      [mqttServerId, controller.mqttServerId].map((id) => this.core.context.getMqttServerConfig(id).catch(() => null)),
    );
    if (!previous || !current) return;
    const shared = await sharesCredentialDestination(previous, current).catch(() => null);
    // Partly the same addresses, or different listeners of one host: revoking could take the active login.
    if (shared === null || (shared && (previous.port !== current.port || previous.useTls !== current.useTls))) return;
    if (shared || (await this.revokeControllerLogin(mqttServerId, controller.hardwareId)))
      await retirements.delete({ controllerId, mqttServerId });
  }

  /**
   * Revokes the controller's MQTT access and removes all of its local state. Returns the MQTT servers whose login could
   * not be revoked.
   */
  async remove(id: number, assertOwned: () => Promise<void> = async () => undefined): Promise<number[]> {
    return this.locks.run(id, () =>
      this.claimConfiguration.run(0, async () => {
        const controller = await this.core.tables.controllers.get(id);
        if (!controller) throw new NotFoundException(`WAGO controller ${id} not found`);
        const leftover: number[] = [];
        const credentialServerId = controllerCredentialServerId(controller);
        if (credentialServerId) {
          await assertOwned();
          if (!(await this.revokeControllerLogin(credentialServerId, controller.hardwareId)))
            leftover.push(credentialServerId);
        }
        if (controller.enrollmentId)
          await this.enrollments.revokeEnrollmentById(controller.enrollmentId, assertOwned).catch(() => {
            this.core.context.logger.warn(`WAGO controller ${id}: the unused enrollment could not be revoked.`);
          });
        await assertOwned();
        // One atomic unit: no half-removed controller, and the declared cascades clear its other rows.
        await this.core.context.persistence.transaction(async (scope) => {
          await this.core.tables.configurationDrafts.delete({ controllerId: id }, { scope });
          await this.core.tables.configurationRevisions.delete({ controllerId: id }, { scope });
          await this.core.tables.controllers.delete({ id }, { scope });
        });
        this.publications.forget(id);
        this.core.controllersChanged();
        await this.mqtt().refreshAfter('controller removal');
        return leftover;
      }),
    );
  }

  /**
   * An MQTT server still retains the configuration of a registration that was removed. A new registration would run it
   * and then refuse its own, lower revisions, so it is cleared before the controller gets its login.
   */
  private async clearLeftConfiguration({
    controller,
    mqttServerId,
    configuration,
  }: {
    controller: WagoController;
    mqttServerId: number;
    configuration: { desiredTopic: string };
  }) {
    if (await this.core.tables.configurationRevisions.count({ controllerId: controller.id })) return;
    await this.core.context.mqtt.publish(mqttServerId, configuration.desiredTopic, '', { qos: 1, retain: true });
  }

  private async prepareClaim(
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
    const controller = await this.core.tables.controllers.get(id);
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
    if (!(await this.core.context.getMqttServerConfig(selectedServerId)))
      throw new NotFoundException(`MQTT server ${selectedServerId} not found`);
    const enrollment = await this.enrollments.activeEnrollment(controller.enrollmentId);
    if (!enrollment)
      throw new ConflictException(
        'the controller enrollment package has expired or was already consumed; create a new one',
      );

    const identity = `wago-controller-${controller.hardwareId}`;
    const settings = await this.settings.get();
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
    const credential = await this.core.context.getMqttCredentialProvisioning().provision({
      mqttServerId: selectedServerId,
      identity,
      username: identity,
      vhost: '/',
      topicPolicy: {
        publish: [`${namespace}/v${CONFIGURATION_PROTOCOL_VERSION}/controllers/${controller.hardwareId}/#`],
        subscribe: [
          configurationDesiredTopic(namespace, controller.hardwareId),
          commandTopic(namespace, controller.hardwareId),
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

  private matchesVerifier(controller: WagoController, verifier: string): boolean {
    const value = verifier.trim();
    return (
      (Boolean(value) && Boolean(controller.fingerprint) && safeEqual(hash(value), hash(controller.fingerprint))) ||
      safeEqual(hash(value), controller.pairingCodeHash)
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
    if (!(await this.core.tables.controllers.update({ id, trustState: 'untrusted', credentialEpoch }, patch)))
      throw new ConflictException('controller has already been claimed');
  }

  private async restoreUnclaimedController(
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
    await this.claimConfiguration.run(0, () =>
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

  private async restoreUnclaimedControllerWhileLocked(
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
    const manual = await this.core.context
      .getMqttCredentialProvisioning()
      .revoke({ mqttServerId, identity, username: identity, vhost: '/' });
    if (manual) throw new ConflictException('Manual permanent credential revocation is required.');
    await assertOwned();
    controller.credentialMqttServerId = null;
    controller.credentialEpoch = null;
    Object.assign(controller, previousController);
    await assertOwned();
    await this.core.tables.controllers
      .update(
        { id: controller.id, credentialEpoch: epoch },
        { credentialMqttServerId: null, credentialEpoch: null, ...previousController },
      )
      .catch((rollbackError) => {
        this.core.context.logger.warn(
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
    const current = await this.core.tables.controllers.get(controller.id);
    if (current) return current.credentialEpoch !== epoch;
    const reclaimed = await this.core.tables.controllers.count({
      hardwareId: controller.hardwareId,
      credentialEpoch: { isNull: false },
    });
    return reclaimed > 0;
  }

  /** Only for a controller without a current login: another server entry may lead to the broker that one is on. */
  private async revokeRetiredLogins(
    { id, hardwareId }: Pick<WagoController, 'id' | 'hardwareId'>,
    assertOwned: () => Promise<void>,
  ): Promise<boolean> {
    const identity = controllerMqttIdentity(hardwareId);
    const retirements = this.core.tables.mqttCredentialRetirements;
    for (const { mqttServerId } of await retirements.find({ where: { controllerId: id } })) {
      await assertOwned();
      const revoked = await this.core.context
        .getMqttCredentialProvisioning()
        .revoke({ mqttServerId, identity, username: identity, vhost: '/' })
        .then(
          (manual) => !manual,
          () => false,
        );
      // Without the server there is nothing left to revoke.
      if (revoked || !(await this.core.context.getMqttServerConfig(mqttServerId).then(Boolean, () => true)))
        await retirements.delete({ controllerId: id, mqttServerId });
    }
    return !(await retirements.count({ controllerId: id }));
  }

  /** False when the server did not delete the controller's login. */
  private async revokeControllerLogin(mqttServerId: number, hardwareId: string): Promise<boolean> {
    const identity = controllerMqttIdentity(hardwareId);
    try {
      const provisioning = this.core.context.getMqttCredentialProvisioning();
      return !(await provisioning.revoke({ mqttServerId, identity, username: identity, vhost: '/' }));
    } catch {
      return false;
    }
  }
}
