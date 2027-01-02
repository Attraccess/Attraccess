import type { ApiError } from '@attraccess/react-query-client';

/** `code` of the 503 the server answers when a device did not do its part. */
export const DEVICE_ACTION_FAILED = 'DEVICE_ACTION_FAILED';

/** What the device did instead. */
export type DeviceFailureKind = 'noAnswer' | 'refused' | 'unconfirmed' | 'failed';

export interface DeviceFailure {
  kind: DeviceFailureKind;
  deviceName?: string;
  /** Why, as far as the server has a text for it. */
  reason?: { en: string; de: string; code?: string };
}

const KINDS: Record<string, DeviceFailureKind> = {
  'transport-dispatch': 'noAnswer',
  'controller-rejection': 'refused',
  'acknowledgement-timeout': 'unconfirmed',
};

/** The device failure an error of the server carries, or null for any other error. */
export function getDeviceFailure(error: unknown): DeviceFailure | null {
  const body = (error as ApiError | undefined)?.body as
    | {
        code?: unknown;
        failureKind?: unknown;
        deviceName?: unknown;
        reason?: { en?: unknown; de?: unknown; code?: unknown };
      }
    | undefined;
  if (body?.code !== DEVICE_ACTION_FAILED) return null;
  const { deviceName, reason } = body;
  return {
    kind: KINDS[String(body.failureKind)] ?? 'failed',
    ...(typeof deviceName === 'string' && deviceName ? { deviceName } : {}),
    ...(typeof reason?.en === 'string' && typeof reason.de === 'string'
      ? { reason: { en: reason.en, de: reason.de, ...(typeof reason.code === 'string' ? { code: reason.code } : {}) } }
      : {}),
  };
}
