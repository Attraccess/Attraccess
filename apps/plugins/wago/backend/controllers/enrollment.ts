import { WagoController } from './entity';

import { ConflictException, NotFoundException, BadRequestException } from '@nestjs/common';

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

import { WagoAudit } from '../audit/index';
import { mayHaveBeenSent } from '../protocol/delivery';
import { type PluginAuditPrincipal, type PluginStoragePatch } from '@attraccess/plugins-backend-sdk';

import {
  WagoControllerBusyError,
  WagoCredentialOperationUncertainError,
  type WagoRemovalOptions,
  type WagoRemovalInfo,
} from './model';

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
    manualCredentials?: { username: string; password: string },
    replaceUndelivered = false,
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
    if (
      manualCredentials &&
      (await this.context.getMqttCredentialProvisioning().availableProviders(selectedServerId)).length
    )
      throw new ConflictException(
        'This broker uses automatic credential provisioning; use the standard claim operation',
      );
    const unfinished = controller.credentialMqttServerId;
    if (unfinished && (!(manualCredentials || replaceUndelivered) || unfinished !== selectedServerId))
      throw new ConflictException(UNFINISHED_CREDENTIAL);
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
    if (unfinished && replaceUndelivered) {
      // Never delivered: a claim saves `claimed` before it publishes. Revoked only under this claim's epoch.
      const manual = await this.context
        .getMqttCredentialProvisioning()
        .revoke({ mqttServerId: selectedServerId, identity, username: identity, vhost: '/' });
      if (manual) throw new ConflictException(UNFINISHED_CREDENTIAL);
      await assertOwned();
    }
    const provisioned =
      manualCredentials ??
      (await this.context.getMqttCredentialProvisioning().provision({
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
      }));
    await assertOwned();
    const credential = 'password' in provisioned ? provisioned : manualCredentials;
    if (!credential) throw new ConflictException('Manual credential provisioning is required');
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

  async claim(
    id: number,
    name: string,
    verifier: string,
    mqttServerId?: number,
    assertOwned: () => Promise<void> = async () => undefined,
    manual?: {
      credentials: { username: string; password: string };
      acknowledged: () => void;
      expiresAt: string;
      dispatched: () => void;
    },
    /**
     * An automatic claim is refused as busy instead of queueing behind another one, first revokes a credential that an
     * earlier attempt created but never delivered, and leaves refreshing the subscriptions to the background.
     */
    { automatic = false }: { automatic?: boolean } = {},
  ): Promise<WagoController> {
    if (automatic && this.claimLocks.has(id))
      throw new WagoControllerBusyError('Another controller operation is active. Retry after it finishes.');
    return this.withClaimLock(id, async () => {
      const prepared = await this.withClaimConfigurationLock(() =>
        this.prepareClaim(id, name, verifier, mqttServerId, assertOwned, manual?.credentials, automatic),
      );
      let rolledBack = false;
      try {
        const acknowledgementToken = randomBytes(24).toString('base64url');
        await assertOwned();
        await this.watchClaimAcknowledgement(
          prepared,
          acknowledgementToken,
          manual ? { acknowledged: manual.acknowledged, assertOwned } : undefined,
        );
        await assertOwned();
        manual?.dispatched();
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
              ...(manual ? { expiresAt: manual.expiresAt } : {}),
            }),
            { qos: 1 },
          );
        } catch (error) {
          // The broker may still hand it to the controller: a credential that may be in use is never revoked.
          if (mayHaveBeenSent(error)) prepared.credentialDelivered = true;
          throw error;
        }
        prepared.credentialDelivered = true;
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
        const mayRefresh =
          !manual ||
          (await assertOwned().then(
            () => true,
            () => false,
          ));
        // The refresh covers every broker, and an unreachable one delays it: it must not use up the short time an
        // automatic claim may hold its controller, nor repeat after each attempt that changed nothing.
        if (automatic) void (rolledBack || this.refreshSubscriptionsAfter('claim'));
        else if (mayRefresh) await this.refreshSubscriptionsAfter('claim');
      }
    });
  }

  async completeManualCredentials(
    id: number,
    input: { name: string; verifier: string; username: string; password: string },
    principal: PluginAuditPrincipal,
    assertOwned: () => Promise<void> = async () => undefined,
  ): Promise<{ controllerId: number; result: 'acknowledged' }> {
    const controller = await this.controllers.get(id);
    if (!controller) throw new NotFoundException('controller not found');
    if (
      input.username !== `wago-controller-${controller.hardwareId}` ||
      !input.password ||
      input.password.length > 4096
    )
      throw new BadRequestException('Supply the controller identity and provisioned password');
    if (!(JSON.parse(controller.capabilities) as string[]).includes('claim-expiry-v1'))
      throw new ConflictException('Install a runtime supporting expiring claims before manual credential fallback');
    return new WagoAudit(this.context).run(principal, id, 'manual_credential_fallback', {}, async () => {
      let active = true;
      let dispatched = false;
      const expiresAt = new Date(Date.now() + 30_000).toISOString();
      const assertActive = async () => {
        if (!active) throw new ConflictException('Controller credential operation ended');
        await assertOwned();
        if (!active) throw new ConflictException('Controller credential operation ended');
      };
      let acknowledged!: () => void;
      const receipt = new Promise<void>((resolve) => {
        acknowledged = resolve;
      });
      let timer: ReturnType<typeof setTimeout> | undefined;
      const expiration = new Promise<never>((_resolve, reject) => {
        timer = setTimeout(() => {
          active = false;
          reject(
            dispatched
              ? new WagoCredentialOperationUncertainError('Controller credential acknowledgement timed out')
              : new ConflictException('Controller credential acknowledgement timed out'),
          );
        }, 30_000);
      });
      try {
        // A timed-out continuation keeps the claim lock until its await settles;
        // assertActive prevents any later persistence, publication or revocation.
        await Promise.race([
          (async () => {
            await this.claim(id, input.name, input.verifier, undefined, assertActive, {
              credentials: { username: input.username, password: input.password },
              acknowledged,
              expiresAt,
              dispatched: () => {
                dispatched = true;
              },
            });
            await receipt;
            await assertActive();
          })(),
          expiration,
        ]);
        return { controllerId: id, result: 'acknowledged' as const };
      } catch (error) {
        if (dispatched && !(error instanceof WagoCredentialOperationUncertainError))
          throw new WagoCredentialOperationUncertainError(
            'Controller credential handoff is uncertain; recover the controller operation before retrying',
          );
        throw error;
      } finally {
        active = false;
        clearTimeout(timer);
        if (controller.enrollmentId) this.clearClaimAcknowledgement(controller.enrollmentId);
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

  async deleteEnrollmentById(id: number, assertOwned: () => Promise<void> = async () => undefined): Promise<void> {
    await assertOwned();
    await this.enrollments.delete({ id });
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
    manualCredentials?: { username: string; password: string },
    assertOwned: () => Promise<void> = async () => undefined,
  ): Promise<{
    id: number;
    broker: { host: string; port: number; useTls: boolean };
    username: string;
    password?: string;
    claimSecret: string;
    expiresAt: string;
    manualInstructions?: readonly string[];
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
    if (!('password' in provisionedCredential) && !manualCredentials) {
      await assertOwned();
      const timer = this.enrollmentExpiryTimers.get(enrollment.id);
      if (timer) clearTimeout(timer);
      this.enrollmentExpiryTimers.delete(enrollment.id);
      await this.enrollments.delete({ id: enrollment.id });
      throw new ConflictException(
        `Manual discovery credentials are required: ${provisionedCredential.instructions.join(' ')}`,
      );
    }
    const credential = 'password' in provisionedCredential ? provisionedCredential : manualCredentials;
    if (!credential?.username.trim() || !credential.password)
      throw new ConflictException('a manual discovery username and password are required');
    await assertOwned();
    if (!('password' in provisionedCredential)) {
      enrollment.identity = credential.username;
      await this.enrollments.update({ id: enrollment.id }, { identity: enrollment.identity });
    }
    await this.subscribeConfiguredServers().catch((error) => {
      this.context.logger.warn(`Could not refresh WAGO MQTT subscriptions after enrollment: ${String(error)}`);
      this.scheduleSubscriptionRetry();
    });
    return {
      id: enrollment.id,
      broker: { host: server.host, port: server.port, useTls: server.useTls },
      username: credential.username,
      password: 'password' in credential ? credential.password : undefined,
      claimSecret,
      expiresAt,
      manualInstructions:
        'instructions' in provisionedCredential
          ? provisionedCredential.instructions.map((instruction) =>
              instruction.replaceAll(identity, () => credential.username),
            )
          : undefined,
    };
  }
}
