import { useCallback, useEffect, useState } from 'react';
import { errorMessage } from '../errorMessage';
import { useMatterLive } from '../useMatterLive';
import { useMatterResource } from '../useMatterResource';
import { getNodeHistory, type HistoryEntry } from './api';

export interface NodeHistory {
  items: HistoryEntry[];
  loading: boolean;
  /** The newest page could not be read (the audit log is unavailable): never shown as an empty history. */
  error: string | null;
  stale: boolean;
  hasMore: boolean;
  loadMore: () => Promise<void>;
  loadingMore: boolean;
  moreError: string | null;
}

/**
 * A node's Actuation History, newest first. The newest page follows the node's `device-health` live topic; older pages
 * are appended on request and dropped when the newest page changes, so the list never mixes two reads out of order.
 */
export function useNodeHistory(nodeRef: string, enabled: boolean): NodeHistory {
  const load = useCallback(() => getNodeHistory(nodeRef), [nodeRef]);
  const first = useMatterResource(load, enabled);
  const { stale } = useMatterLive({ topic: 'device-health', identifier: nodeRef, enabled, refetch: first.refetch });
  const [older, setOlder] = useState<{ items: HistoryEntry[]; nextCursor: string | null } | null>(null);
  const [loadingMore, setLoadingMore] = useState(false);
  const [moreError, setMoreError] = useState<string | null>(null);

  useEffect(() => {
    setOlder(null);
    setMoreError(null);
  }, [first.data]);

  const nextCursor = older ? older.nextCursor : (first.data?.nextCursor ?? null);
  const loadMore = useCallback(async () => {
    if (!nextCursor) return;
    setLoadingMore(true);
    try {
      const page = await getNodeHistory(nodeRef, nextCursor);
      setOlder((previous) => ({ items: [...(previous?.items ?? []), ...page.items], nextCursor: page.nextCursor }));
      setMoreError(null);
    } catch (failure) {
      setMoreError(errorMessage(failure));
    } finally {
      setLoadingMore(false);
    }
  }, [nodeRef, nextCursor]);

  return {
    items: [...(first.data?.items ?? []), ...(older?.items ?? [])],
    loading: first.loading,
    error: first.data ? null : first.error,
    stale,
    hasMore: nextCursor !== null,
    loadMore,
    loadingMore,
    moreError,
  };
}
