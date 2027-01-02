import { ConflictException } from '@nestjs/common';
import { createHash, timingSafeEqual } from 'node:crypto';
import { parseObject } from '../protocol/index';
import { WagoController } from './entity';

export const ENROLLMENT_RETRY_MS = 60_000;

export const MAX_PENDING_CONFIGURATION_REPORTS = 100;

export const PLUGIN_CONTEXT = Symbol.for('attraccess.plugin.context');

export function hash(value: string): string {
  return createHash('sha256').update(value).digest('hex');
}

export function safeEqual(left: string, right: string): boolean {
  return left.length === right.length && timingSafeEqual(Buffer.from(left), Buffer.from(right));
}

export function isClaimAcknowledgement(payload: Buffer, token: string): boolean {
  try {
    const value = parseObject(payload, 'claim acknowledgement') as { acknowledgementToken?: unknown };
    return typeof value.acknowledgementToken === 'string' && safeEqual(value.acknowledgementToken, token);
  } catch {
    return false;
  }
}

export function isValidHardwareId(hardwareId: string): boolean {
  return Boolean(hardwareId) && !/[/+#]/.test(hardwareId);
}

export class MqttSubscriptionError extends Error {
  constructor(readonly mqttError: unknown) {
    super(String(mqttError));
  }
}

/** Expected contention: another operation holds the controller. Retried silently. */
export class WagoControllerBusyError extends ConflictException {}

export type WagoControllerSummary = Omit<
  WagoController,
  'fingerprint' | 'pairingCodeHash' | 'credentialMqttServerId' | 'credentialEpoch' | 'lastSequence'
> & {
  /** Stored as a decimal string of at most 15 digits. */
  lastSequence: number;
  connectivity: 'online' | 'stale' | 'untrusted';
};
