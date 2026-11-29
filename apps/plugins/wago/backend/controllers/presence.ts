import { FAST_HEARTBEAT_CAPABILITY } from '../../shared/capabilities';
import { parseControllerJson } from '../protocol/index';

/** Silence after which a controller counts as stale: three missed heartbeats of a runtime that sends them every 30 s. */
export const STALE_AFTER_MS = 90_000;

/** The same for a runtime that advertises the fast heartbeat: two missed 10 s heartbeats and some transit time. */
export const FAST_STALE_AFTER_MS = 25_000;

/** Whether the runtime advertises the 10 s heartbeat. `capabilities` as a list or as the JSON text a row stores. */
export function hasFastHeartbeat(capabilities: string | readonly string[] | null | undefined): boolean {
  let list: unknown = capabilities;
  if (typeof capabilities === 'string') {
    try {
      list = JSON.parse(capabilities);
    } catch {
      list = [];
    }
  }
  return Array.isArray(list) && list.includes(FAST_HEARTBEAT_CAPABILITY);
}

/** `capabilities` as a list or as the JSON text a controller row stores. */
export function staleAfterMs(capabilities: string | readonly string[] | null | undefined): number {
  return hasFastHeartbeat(capabilities) ? FAST_STALE_AFTER_MS : STALE_AFTER_MS;
}

/** The connection a controller's MQTT last will names, or null for a payload that is not one. */
export function parseLastWill(payload: Buffer): { streamId: string; connection: number } | null {
  let value: { streamId?: unknown; connection?: unknown } | null;
  try {
    value = parseControllerJson(payload, 'last will') as typeof value;
  } catch {
    return null;
  }
  if (typeof value?.streamId !== 'string' || !value.streamId || value.streamId.length > 128) return null;
  if (!Number.isSafeInteger(value.connection) || (value.connection as number) < 1) return null;
  return { streamId: value.streamId.toLowerCase(), connection: value.connection as number };
}
