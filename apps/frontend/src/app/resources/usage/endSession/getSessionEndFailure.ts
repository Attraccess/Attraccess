import type { ApiError } from '@attraccess/react-query-client';
import { DeviceFailure, getDeviceFailure } from '../deviceFailure/getDeviceFailure';

/** A session that keeps running because a device did not do its part when it was to end. */
export interface SessionEndFailure extends DeviceFailure {
  /** The session that keeps running. */
  usageId: number;
  /** Whether the user may end it anyway. */
  canForceEnd: boolean;
}

/** The failed end an error of the server carries, or null for any other error. */
export function getSessionEndFailure(error: unknown): SessionEndFailure | null {
  const failure = getDeviceFailure(error);
  const body = (error as ApiError | undefined)?.body as { usageId?: unknown; canForceEnd?: unknown } | undefined;
  if (!failure || typeof body?.usageId !== 'number') return null;
  return { ...failure, usageId: body.usageId, canForceEnd: body.canForceEnd === true };
}
