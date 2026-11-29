import {
  PLUGIN_CONTEXT,
  type PluginAuditPrincipal,
  type PluginContext,
  type PluginMqttSubscription,
} from '@attraccess/plugins-backend-sdk';
import { ConflictException, Inject, Injectable, NotFoundException } from '@nestjs/common';
import { randomBytes } from 'node:crypto';
import { CONTROLLER_CLOCK_TOLERANCE_MS } from '../../shared/clock';
import { sourceTime } from '../diagnostics/envelope';
import { STALE_AFTER_MS } from '../controllers/presence';
import { normalizeOperationalPrefix, parseControllerJson } from '../protocol/index';
import { WagoAudit } from '../audit/index';
import { openWagoStorage, type WagoControllerRow, type WagoCredentialRotationRow } from '../storage';
import { type CommissioningOperationGuard } from '../runtime/operation-guard';

export class WagoCredentialRotationUncertainError extends ConflictException {
  constructor() {
    super('Credential rotation is incomplete. Inspect its recovery state and retry the pending handoff.');
  }
}

/** Rotation recovery record. Never expose it (or its encrypted credentials) through an API. */
export type WagoCredentialRotationEntity = WagoCredentialRotationRow;

export const CAPABILITY = 'credential-rotation-v1';

export const WAIT_MS = 30_000;

export type Credential = { username: string; password: string };

export function assertRotationController(
  controller: WagoControllerRow,
  retry: boolean,
): asserts controller is WagoControllerRow & { mqttServerId: number } {
  if (controller.trustState !== 'claimed' || !controller.mqttServerId || controller.compatibilityError)
    throw new ConflictException('A compatible claimed controller is required.');
  if (
    'credentialMqttServerId' in controller &&
    controller.credentialMqttServerId != null &&
    controller.credentialMqttServerId !== controller.mqttServerId
  )
    throw new ConflictException('Use the original credential broker before rotating credentials.');
  let capabilities: unknown;
  try {
    capabilities = JSON.parse(controller.capabilities);
  } catch {
    capabilities = [];
  }
  if (!Array.isArray(capabilities) || !capabilities.includes(CAPABILITY))
    throw new ConflictException('Install a runtime supporting credential-rotation-v1 before rotating credentials.');
  const heartbeatAt = sourceTime(controller.lastHeartbeatAt);
  const now = Date.now();
  // A discovery announcement cannot establish that the permanent runtime is subscribed. The stored heartbeat is a
  // checkpoint written about every 30 s, so the fast-heartbeat threshold would refuse healthy controllers.
  // Retry only delivers an already rotated credential; allow recovery without a fresh heartbeat.
  if (
    !retry &&
    (heartbeatAt === null ||
      heartbeatAt > now + CONTROLLER_CLOCK_TOLERANCE_MS ||
      now - heartbeatAt >= STALE_AFTER_MS)
  )
    throw new ConflictException('Wait for a fresh permanent controller heartbeat before rotating credentials.');
}

export function checkPendingRotation(
  previous: WagoCredentialRotationEntity | null,
  credentialEpoch: string,
  retry: boolean,
  mqttServerId: number,
  prefix: string,
) {
  if (previous && previous.credentialEpoch !== credentialEpoch)
    throw new ConflictException('Recover the previous credential registration before rotating again.');
  if (previous && previous.phase !== 'completed' && !retry)
    throw new ConflictException('Retry the pending credential handoff instead of rotating again.');
  if (retry && (!previous || previous.phase === 'provisioning'))
    throw new ConflictException('Broker rotation completion is uncertain. Recover broker credentials before retrying.');
  if (retry && previous?.phase === 'completed') return { state: 'completed' as const, revision: previous.revision };
  if (previous && (previous.mqttServerId !== mqttServerId || previous.prefix !== prefix))
    throw new ConflictException('Credential rotation must use its original broker and namespace.');
  return undefined;
}

@Injectable()
export class WagoCredentialRotationService {
  public constructor(@Inject(PLUGIN_CONTEXT) protected readonly context: PluginContext) {}

  protected async handoff(
    hardwareId: string,
    row: WagoCredentialRotationEntity,
    credential: Credential,
    guard: CommissioningOperationGuard,
  ) {
    const topic = `${row.prefix}/v1/controllers/${hardwareId}/credentials/rotate`;
    const expiry = Math.min(Date.now() + WAIT_MS, guard.deadline);
    let subscription: PluginMqttSubscription | undefined;
    let closed = false;
    let acknowledge!: () => void;
    const acknowledged = new Promise<void>((resolve) => {
      acknowledge = resolve;
    });
    let reject!: () => void;
    const cancelled = new Promise<never>((_resolve, fail) => {
      reject = () => fail(new Error('rotation_incomplete'));
    });
    const timer = setTimeout(reject, Math.max(0, expiry - Date.now()));
    guard.signal.addEventListener('abort', reject, { once: true });
    if (guard.signal.aborted) reject();
    try {
      await Promise.race([
        (async () => {
          await guard.assertOwned();
          const pending = await this.context.mqtt.subscribe(row.mqttServerId, `${topic}/ack`, (message) => {
            if (
              closed ||
              guard.signal.aborted ||
              message.serverId !== row.mqttServerId ||
              message.topic !== `${topic}/ack`
            )
              return;
            try {
              const ack = parseControllerJson(message.payload, 'rotation acknowledgement') as Record<
                string,
                unknown
              > | null;
              if (
                ack?.credentialEpoch === row.credentialEpoch &&
                ack?.revision === row.revision &&
                ack?.token === row.token &&
                ack?.status === 'reconnected'
              )
                acknowledge();
            } catch {
              /* Ignore untrusted broker data. */
            }
          });
          if (closed) {
            pending.unsubscribe();
            return;
          }
          subscription = pending;
          await guard.assertOwned();
          if (closed) return;
          await this.context.mqtt.publish(
            row.mqttServerId,
            topic,
            JSON.stringify({
              ...credential,
              credentialEpoch: row.credentialEpoch,
              revision: row.revision,
              token: row.token,
              // The runtime ignores an expiry more than WAIT_MS ahead of its own clock, which may run behind.
              expiresAt: new Date(Math.min(expiry, Date.now() + WAIT_MS - CONTROLLER_CLOCK_TOLERANCE_MS)).toISOString(),
            }),
            { qos: 1, retain: false },
          );
          await acknowledged;
        })(),
        cancelled,
      ]);
    } finally {
      closed = true;
      clearTimeout(timer);
      guard.signal.removeEventListener('abort', reject);
      subscription?.unsubscribe();
    }
  }

  /**
   * A controller claimed before the claim carried its credential epoch never offers rotation over MQTT. Its first
   * rotation goes over managed SSH instead: re-applying the current broker provisions a new password and writes it,
   * with an epoch, into the controller's state. Returns that change, or null when MQTT rotation applies.
   */
  async epochDelivery(controllerId: number): Promise<{ targetHost: string; mqttServerId: number } | null> {
    const controller = await this.tables.controllers.get(controllerId);
    if (controller?.trustState !== 'claimed' || !controller.mqttServerId || controller.compatibilityError) return null;
    // Only a permanent heartbeat says what the claimed runtime offers; discovery never advertises rotation.
    const heartbeatAt = sourceTime(controller.lastHeartbeatAt);
    if (controller.capabilities.includes(`"${CAPABILITY}"`)) return null;
    // Rotation over MQTT would only say the runtime lacks the capability; the real precondition is a heartbeat.
    if (heartbeatAt === null || Date.now() - heartbeatAt >= STALE_AFTER_MS)
      throw new ConflictException(
        'The controller must be online to rotate its credentials. Try again when it is online.',
      );
    const access = await this.tables.managedAccess.findOne({ where: { controllerId, state: 'managed' } });
    if (!access)
      throw new ConflictException(
        'This controller was set up by an older Attraccess version and has no automatic SSH access, so its credentials cannot be rotated. Remove it (use Force delete if removal stops) and commission it again.',
      );
    return { targetHost: access.host, mqttServerId: controller.mqttServerId };
  }

  async rotate(
    controllerId: number,
    prefix: string,
    principal: PluginAuditPrincipal,
    guard: CommissioningOperationGuard,
    retry = false,
  ) {
    await guard.assertOwned();
    const controller = await this.tables.controllers.get(controllerId);
    if (!controller) throw new NotFoundException('WAGO controller not found');
    assertRotationController(controller, retry);
    const credentialEpoch: unknown = controller.credentialEpoch;
    if (
      typeof credentialEpoch !== 'string' ||
      !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(credentialEpoch)
    )
      throw new ConflictException('Re-enroll this controller with a credential epoch before rotating credentials.');
    prefix = normalizeOperationalPrefix(prefix);
    const identity = `wago-controller-${controller.hardwareId}`;
    const previous = await this.tables.credentialRotations.get(controllerId);
    const completed = checkPendingRotation(previous, credentialEpoch, retry, controller.mqttServerId, prefix);
    if (completed) return completed;
    const lifecycle = new WagoAudit(this.context).begin(principal, controllerId, 'credential_rotation');
    await lifecycle.attempt();
    let uncertain = retry;
    try {
      let row = previous;
      if (!retry) {
        const revision = (previous?.revision ?? 0) + 1;
        if (!Number.isSafeInteger(revision)) throw new ConflictException('Credential rotation revision exhausted.');
        row = {
          controllerId,
          revision,
          credentialEpoch,
          phase: 'provisioning',
          mqttServerId: controller.mqttServerId,
          prefix,
          token: randomBytes(32).toString('base64url'),
          encryptedCredentials: null,
        };
        await guard.assertOwned();
        await this.tables.credentialRotations.upsert(row, { conflictOn: ['controllerId'] });
        await guard.assertOwned();
        const root = `${prefix}/v1/controllers/${controller.hardwareId}`;
        uncertain = true;
        const credential = await this.context.getMqttCredentialProvisioning().rotate({
          mqttServerId: row.mqttServerId,
          identity,
          username: identity,
          vhost: '/',
          topicPolicy: {
            publish: [`${root}/#`],
            subscribe: [`${root}/configuration/desired`, `${root}/commands`, `${root}/credentials/rotate`],
          },
        });
        await guard.assertOwned();
        if (!('password' in credential)) {
          uncertain = false;
          // The manual-provider response is instructions only, not a completed broker mutation.
          if (previous) await this.tables.credentialRotations.upsert(previous, { conflictOn: ['controllerId'] });
          else await this.tables.credentialRotations.delete({ controllerId });
          throw new ConflictException('Automatic broker credential rotation is unavailable.');
        }
        if (credential.username !== identity || !credential.password || credential.password.length > 4096)
          throw new ConflictException('Broker credential rotation needs recovery.');
        const plaintext = JSON.stringify({ username: identity, password: credential.password });
        const encrypted = this.context.secrets.encrypt(plaintext);
        if (!encrypted || encrypted === plaintext || this.context.secrets.decrypt(encrypted) !== plaintext)
          throw new ConflictException('Credential recovery storage is unavailable.');
        row = { ...row, encryptedCredentials: encrypted, phase: 'pending' };
        await guard.assertOwned();
        // Compare-and-set: only the rotation that provisioned this revision may publish its recovery record.
        const stored = await this.tables.credentialRotations.update(
          { controllerId, revision: row.revision, phase: 'provisioning' },
          { encryptedCredentials: encrypted, phase: 'pending' },
        );
        if (!stored) throw new ConflictException('Credential recovery storage is unavailable.');
      }
      if (!row?.encryptedCredentials) throw new ConflictException('Credential recovery storage is unavailable.');
      const credential = JSON.parse(this.context.secrets.decrypt(row.encryptedCredentials)) as Credential;
      if (
        credential.username !== identity ||
        typeof credential.password !== 'string' ||
        !credential.password ||
        credential.password.length > 4096
      )
        throw new ConflictException('Credential recovery storage is unavailable.');
      await this.handoff(controller.hardwareId, row, credential, guard);
      await guard.assertOwned();
      const completed = await this.tables.credentialRotations.update(
        { controllerId, revision: row.revision, phase: 'pending', token: row.token },
        { phase: 'completed', encryptedCredentials: null },
      );
      if (!completed) throw new ConflictException('Credential rotation changed during the handoff.');
      row = { ...row, phase: 'completed', encryptedCredentials: null };
      await guard.assertOwned();
      await lifecycle.finish('succeeded');
      return { state: 'completed' as const, revision: row.revision };
    } catch {
      await lifecycle.finish('failed');
      if (uncertain) throw new WagoCredentialRotationUncertainError();
      throw new ConflictException(
        'Credential rotation is incomplete. Inspect its recovery state and retry the pending handoff.',
      );
    }
  }

  /** Call inside guarded removal, before its existing broker revocation; deletion then cascades this row. */
  async assertRemovalBroker(controllerId: number, mqttServerId: number): Promise<void> {
    const row = await this.tables.credentialRotations.get(controllerId);
    if (row && row.mqttServerId !== mqttServerId)
      throw new ConflictException('Revoke the original rotation broker identity before removing this controller.');
  }

  async status(controllerId: number) {
    const row = await this.tables.credentialRotations.get(controllerId);
    return row ? { state: row.phase, revision: row.revision } : { state: 'none' as const };
  }

  protected get tables() {
    return openWagoStorage(this.context);
  }
}
