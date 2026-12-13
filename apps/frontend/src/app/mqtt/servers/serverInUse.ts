import type { ApiError } from '@attraccess/react-query-client';
import { getApiErrorCode } from '../../../utils/apiError';

export interface ServerInUse {
  serverName: string;
  devices: { id: string; name: string }[];
}

/** The self-defined devices that keep a server from being deleted; null when deleting failed for another reason. */
export function devicesUsingServer(error: unknown): ServerInUse['devices'] | null {
  if (getApiErrorCode(error as ApiError | Error) !== 'MQTT_SERVER_USED_BY_DEVICES') return null;
  const { devices } = (error as ApiError).body as { devices?: ServerInUse['devices'] };
  return devices ?? [];
}
