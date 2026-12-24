import { HttpException } from '@nestjs/common';
import {
  DEVICE_ACTION_FAILED,
  type DeviceActionFailure,
  type ExternalEffectFailureError,
} from '../../../../resources/flows/errors/external-effect-failure.error';
import type { SessionEndFailedError } from '../../../../resources/usage/errors/session-end-failed.error';

/** Codes of a start and a stop whose device did not do its part. */
export const START_DEVICE_FAILED = 'START_DEVICE_FAILED';
export const SESSION_END_DEVICE_FAILED = 'SESSION_END_DEVICE_FAILED';

/** What the reader's text says about the device; it never claims that a device that refused did not answer. */
const KINDS = {
  'transport-dispatch': 'no-answer',
  'acknowledgement-timeout': 'unconfirmed',
  'controller-rejection': 'refused',
  'node-failure': 'failed',
} as const satisfies Record<ExternalEffectFailureError['failureKind'], string>;

export interface ReaderDeviceFailure {
  kind: (typeof KINDS)[keyof typeof KINDS];
  deviceName?: string;
  reason?: { en: string; de: string };
}

/** What the reader offers after a failed stop (capabilities.sessionEndFailure). */
export interface ReaderSessionEndFailure extends ReaderDeviceFailure {
  /** The session that keeps running, for the next try. */
  usageId: number;
  canForceEnd: boolean;
  canContactManager: boolean;
}

/**
 * The refusal of a start whose device did not do its part, or null for any other error. Told by the response body: an
 * error from another API instance is no `ExternalEffectFailureError` any more.
 */
export function startDeviceFailureOf(error: unknown) {
  const body = error instanceof HttpException ? (error.getResponse() as Record<string, unknown>) : null;
  if (body?.code !== DEVICE_ACTION_FAILED) return null;
  const failure = body as DeviceActionFailure;
  const failureKind = body.failureKind as ExternalEffectFailureError['failureKind'];
  return { error: START_DEVICE_FAILED, failure: readerDeviceFailure({ failure, failureKind }) };
}

export function readerDeviceFailure({
  failure,
  failureKind,
}: Pick<ExternalEffectFailureError, 'failure' | 'failureKind'>): ReaderDeviceFailure {
  const { deviceName, reason } = failure;
  return {
    kind: KINDS[failureKind],
    ...(deviceName ? { deviceName } : {}),
    ...(reason ? { reason: { en: reason.en, de: reason.de } } : {}),
  };
}

export function readerSessionEndFailure(error: SessionEndFailedError): ReaderSessionEndFailure {
  return { ...readerDeviceFailure(error), ...error.details, canContactManager: true };
}
