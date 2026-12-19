import { useCallback, useEffect, useState } from 'react';
import { errorMessage } from '../errorMessage';
import { queryKeys } from '../queryKeys';
import { useMatterLiveQuery } from '../useMatterLiveQuery';
import { getNodeHistory, type HistoryEntryView } from './api';

export interface NodeHistory {
  items: HistoryEntryView[];
  loading: boolean;
  /** The newest page could not be read (the audit log is unavailable): never shown as an empty history. */
  error: string | null;
  /** What that read threw, to translate its code. */
  failure: unknown;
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
export function useNodeHistory(nodeId: string, enabled: boolean): NodeHistory {
  const first = useMatterLiveQuery({
    queryKey: queryKeys.history(nodeId),
    queryFn: () => getNodeHistory(nodeId),
    enabled,
    topic: 'device-health',
    identifier: nodeId,
    live: false,
  });
  const { stale } = first;
  const [older, setOlder] = useState<{ items: HistoryEntryView[]; nextCursor: string | null } | null>(null);
  const [loadingMore, setLoadingMore] = useState(false);
  const [moreError, setMoreError] = useState<string | null>(null);

  useEffect(() => {
    setOlder(null);
    setMoreError(null);
  }, [first.updatedAt]);

  const nextCursor = older ? older.nextCursor : (first.data?.nextCursor ?? null);
  const loadMore = useCallback(async () => {
    if (!nextCursor) return;
    setLoadingMore(true);
    try {
      const page = await getNodeHistory(nodeId, nextCursor);
      setOlder((previous) => ({ items: [...(previous?.items ?? []), ...page.items], nextCursor: page.nextCursor }));
      setMoreError(null);
    } catch (failure) {
      setMoreError(errorMessage(failure));
    } finally {
      setLoadingMore(false);
    }
  }, [nodeId, nextCursor]);

  return {
    items: [...(first.data?.items ?? []), ...(older?.items ?? [])],
    loading: first.loading,
    error: first.data ? null : first.error,
    failure: first.failure,
    stale,
    hasMore: nextCursor !== null,
    loadMore,
    loadingMore,
    moreError,
  };
}
