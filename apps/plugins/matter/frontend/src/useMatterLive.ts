import { usePluginLiveUpdates } from '@attraccess/plugins-frontend-sdk';
import { useQueryClient, type QueryKey } from '@tanstack/react-query';
import { useCallback, useRef, useState } from 'react';

/** While the live topic is unavailable the data is refreshed by polling at this interval. */
export const LIVE_FALLBACK_POLL_MS = 15_000;

/**
 * Follows a live topic of this plugin and keeps the queries of `queryKeys` in step. A signal ("something changed")
 * refetches them through REST, so the read is authorized again; a reconnect refetches because signals may have been
 * missed. Several components on one topic may all refetch the same key: a read that is already running is not started
 * again, so one signal sends at most one request per key. When the topic is unavailable (rejected, or the transport is
 * down) the data is flagged as possibly stale (returned) and the caller polls its query every LIVE_FALLBACK_POLL_MS
 * until the topic works again (see useMatterLiveQuery). Returns that flag.
 *
 * The SDK only reports a topic as unavailable when the host has a live-updates client. Every host this plugin runs on
 * has one (`plugin.json` requires Attraccess 2.0.0 or later), so there is no separate fallback for a host without it.
 */
export function useMatterLive(options: {
  topic: 'devices' | 'device-state' | 'device-health';
  identifier?: string;
  enabled: boolean;
  queryKeys: readonly QueryKey[];
}): { stale: boolean } {
  const { topic, identifier, enabled, queryKeys } = options;
  const queryClient = useQueryClient();
  const [stale, setStale] = useState(false);
  const latest = useRef(queryKeys);
  latest.current = queryKeys;

  const changed = useCallback(() => {
    setStale(false);
    for (const queryKey of latest.current) {
      void queryClient.invalidateQueries({ queryKey, exact: true }, { cancelRefetch: false });
    }
  }, [queryClient]);

  usePluginLiveUpdates({
    plugin: 'matter',
    topic,
    identifier,
    enabled,
    onUpdate: changed,
    onReconnect: changed,
    onUnavailable: () => setStale(true),
  });

  return { stale };
}
