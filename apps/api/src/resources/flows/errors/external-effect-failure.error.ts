import { knownDeviceReasonText } from '@attraccess/application-models';
import { ServiceUnavailableException } from '@nestjs/common';
import { DeviceNodeFailure } from '../../../devices/errors';
import type { FlowFailureKind } from '../node-executors/node-executor.interface';

/** Machine-readable code of `ExternalEffectFailureError` (field `code` of the 503 body). */
export const DEVICE_ACTION_FAILED = 'DEVICE_ACTION_FAILED';

/** Why a device did not do its part, for clients: only what has a text in both languages. */
export interface DeviceActionFailure {
  /** The name of the device; absent when nobody knows it. */
  deviceName?: string;
  /** The reason the device or its plugin gave, with its text; absent for a reason without a text. */
  reason?: { code: string; en: string; de: string };
}

/** What a device node says about its failure: its result, the only value of the payload. */
function deviceActionFailureOf(cause: unknown): DeviceActionFailure {
  if (!(cause instanceof DeviceNodeFailure)) return {};
  const [result] = Object.values(cause.payload) as ({ [key: string]: unknown } | undefined)[];
  const { deviceId, deviceName, reason } = result ?? {};
  const text = typeof reason === 'string' ? knownDeviceReasonText(reason) : null;
  return {
    // Without a known name the result carries the ID, which tells people nothing.
    ...(typeof deviceName === 'string' && deviceName && deviceName !== deviceId ? { deviceName } : {}),
    ...(text ? { reason: { code: reason as string, en: text.en, de: text.de } } : {}),
  };
}

export class ExternalEffectFailureError extends ServiceUnavailableException {
  readonly failure: DeviceActionFailure;

  constructor(
    message: string,
    readonly cause: unknown,
    readonly failureKind: FlowFailureKind = 'node-failure',
    /** Further fields of the response body. */
    details: Record<string, unknown> = {},
  ) {
    const failure = deviceActionFailureOf(cause);
    super({
      statusCode: 503,
      error: 'External effect failed',
      code: DEVICE_ACTION_FAILED,
      message,
      failureKind,
      ...failure,
      ...details,
    });
    this.failure = failure;
    this.name = 'ExternalEffectFailureError';
  }
}
