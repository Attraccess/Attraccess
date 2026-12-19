import type { QueryKey } from '@tanstack/react-query';
import type { MatterResource } from './matterResource';
import { LIVE_FALLBACK_POLL_MS, useMatterLive } from './useMatterLive';
import { useMatterQuery } from './useMatterQuery';

/** A live read still running after this long counts as failed: a hung one would block the polls and signals after it. */
export const LIVE_REQUEST_TIMEOUT_MS = 30_000;

/**
 * A REST read kept current by a live topic of the plugin: a signal refetches it, and while the topic is unavailable it
 * is flagged `stale` and polled every LIVE_FALLBACK_POLL_MS (while the browser tab is visible). `live` (default) drops
 * the data while the read fails; `recheck` asks for another poll interval while the topic works.
 */
export function useMatterLiveQuery<T>(options: {
  queryKey: QueryKey;
  queryFn: () => Promise<T>;
  enabled: boolean;
  topic: 'devices' | 'device-state' | 'device-health';
  identifier?: string;
  live?: boolean;
  recheck?: (data: T | undefined) => number | false;
}): MatterResource<T> & { stale: boolean } {
  const { queryKey, queryFn, enabled, topic, identifier, live = true, recheck } = options;
  const { stale } = useMatterLive({ topic, identifier, enabled, queryKeys: [queryKey] });
  const resource = useMatterQuery({
    queryKey,
    queryFn,
    enabled,
    live,
    pollMs: (data) => (stale ? LIVE_FALLBACK_POLL_MS : (recheck?.(data) ?? false)),
    timeoutMs: LIVE_REQUEST_TIMEOUT_MS,
  });
  return { ...resource, stale };
}
