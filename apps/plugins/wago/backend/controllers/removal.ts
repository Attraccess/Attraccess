import { BadRequestException, ConflictException } from '@nestjs/common';
import type { MqttCredentialProvisioningHostProvider } from '@attraccess/plugins-backend-sdk';
import type { WagoStorage } from '../storage';
import type { WagoController } from './entity';
import type { WagoRemovalCredential, WagoRemovalCredentialKey, WagoRemovalOptions } from './model';

const MAX_CONFIRMED_CREDENTIALS = 100;

/** The broker user of the controller's own MQTT credential. */
export const controllerMqttIdentity = (hardwareId: string) => `wago-controller-${hardwareId}`;

/** The MQTT server holding the controller's own broker credential, if it has one. */
export const controllerCredentialServerId = (
  controller: Pick<WagoController, 'credentialMqttServerId' | 'trustState' | 'mqttServerId'>,
): number | null =>
  controller.credentialMqttServerId ?? (controller.trustState === 'claimed' ? controller.mqttServerId : null);

/**
 * The broker credentials removing the controller would have to revoke by hand: its own credential and every unconsumed,
 * unrevoked enrollment of it or of its commissioning sessions, each on a server without an automatic provider.
 * The same set the removal revokes, so a removal that passes this check does not stop on the broker. No secrets.
 */
export async function manualRemovalCredentials(
  storage: Pick<WagoStorage, 'enrollments' | 'commissioningSessions'>,
  provisioning: Pick<MqttCredentialProvisioningHostProvider, 'availableProviders'>,
  controller: WagoController,
): Promise<WagoRemovalCredential[]> {
  const candidates: WagoRemovalCredentialKey[] = [];
  const credentialServerId = controllerCredentialServerId(controller);
  if (credentialServerId)
    candidates.push({ mqttServerId: credentialServerId, username: controllerMqttIdentity(controller.hardwareId) });
  const enrollmentIds = new Set<number>();
  if (controller.enrollmentId) enrollmentIds.add(controller.enrollmentId);
  const sessions = await storage.commissioningSessions.find({ where: { hardwareId: controller.hardwareId } });
  for (const session of sessions) if (session.enrollmentId != null) enrollmentIds.add(session.enrollmentId);
  for (const enrollmentId of enrollmentIds) {
    const enrollment = await storage.enrollments.get(enrollmentId);
    if (enrollment && !enrollment.consumedAt && !enrollment.revokedAt)
      candidates.push({ mqttServerId: enrollment.mqttServerId, username: enrollment.identity });
  }
  const credentials: WagoRemovalCredential[] = [];
  const automatic = new Map<number, boolean>();
  for (const candidate of candidates) {
    if (!automatic.has(candidate.mqttServerId))
      automatic.set(candidate.mqttServerId, (await provisioning.availableProviders(candidate.mqttServerId)).length > 0);
    if (automatic.get(candidate.mqttServerId) || credentials.some((item) => sameCredential(item, candidate))) continue;
    credentials.push({ ...candidate, vhost: '/' });
  }
  return credentials;
}

/**
 * Whether the operator confirmed revoking exactly this broker credential by hand. Manual instructions for a credential
 * the dialog did not list (a provider that was unreachable when the removal ran, say) are never accepted.
 */
export function manualRevocationConfirmed(options: WagoRemovalOptions, credential: WagoRemovalCredentialKey): boolean {
  return options.manuallyRevoked?.some((item) => sameCredential(item, credential)) ?? false;
}

/** The 409 for broker credentials that still need revoking by hand, worded like the host's manual instructions. */
export function manualRevocationConflict(credentials: readonly WagoRemovalCredential[]): ConflictException {
  const steps = credentials.map(
    (item) => `Remove or disable MQTT user "${item.username}" and its ACLs in vhost "${item.vhost}".`,
  );
  return new ConflictException(
    `Manual credential revocation is required: ${[
      ...steps,
      'Do not grant wildcard, administrator, configure, or cross-device permissions.',
    ].join(' ')}`,
  );
}

/**
 * Validates the confirmation body strictly: `credentialsRevoked: true`, the credentials the dialog listed, and an
 * optional boolean `force`. Anything else is a 400.
 */
export function parseManualRevocationBody(body: unknown): { force: boolean; credentials: WagoRemovalCredentialKey[] } {
  const input = body as { credentialsRevoked?: unknown; credentials?: unknown; force?: unknown } | null;
  if (
    !input ||
    typeof input !== 'object' ||
    Array.isArray(input) ||
    Object.keys(input).some((key) => !['credentialsRevoked', 'credentials', 'force'].includes(key)) ||
    input.credentialsRevoked !== true
  )
    throw new BadRequestException('Confirm that the MQTT credentials were revoked');
  if (input.force !== undefined && typeof input.force !== 'boolean')
    throw new BadRequestException('force must be true or false');
  if (
    !Array.isArray(input.credentials) ||
    input.credentials.length > MAX_CONFIRMED_CREDENTIALS ||
    !input.credentials.every(isCredentialKey)
  )
    throw new BadRequestException('credentials must list the revoked MQTT users as { mqttServerId, username }');
  return {
    force: input.force === true,
    credentials: input.credentials.map(({ mqttServerId, username }) => ({ mqttServerId, username })),
  };
}

function isCredentialKey(value: unknown): value is WagoRemovalCredentialKey {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return false;
  const item = value as Record<string, unknown>;
  return (
    Object.keys(item).every((key) => key === 'mqttServerId' || key === 'username') &&
    Number.isSafeInteger(item.mqttServerId) &&
    (item.mqttServerId as number) > 0 &&
    typeof item.username === 'string' &&
    item.username.length > 0 &&
    item.username.length <= 255
  );
}

function sameCredential(left: WagoRemovalCredentialKey, right: WagoRemovalCredentialKey): boolean {
  return left.mqttServerId === right.mqttServerId && left.username === right.username;
}
