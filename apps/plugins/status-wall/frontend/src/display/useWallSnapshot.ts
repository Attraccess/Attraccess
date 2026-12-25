import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useCallback, useState } from 'react';
import { getWallSnapshot } from '../api';
import { useWallEvents } from './useWallEvents';

/** Fallback refresh: picks up renamed or re-pictured resources and maintenance that starts on schedule. */
export const POLL_INTERVAL_MS = 60_000;
/** A wall that was shown before counts its link as invalid only after this many polls in a row answered 404. */
const GONE_AFTER_POLLS = 3;

/** Unknown, replaced and deleted links all answer 404. So does a reverse proxy while the server restarts. */
const isNotFound = (error: unknown) => (error as { status?: number } | null)?.status === 404;

const snapshotKey = (token: string) => ['status-wall', 'snapshot', token];

/** What the 404 answers of a link add up to. */
interface LinkState {
  token: string;
  misses: number;
  /** When the last counted 404 arrived, on the monotonic clock. */
  missedAt: number;
  gone: boolean;
}

const working = (token: string): LinkState => ({ token, misses: 0, missedAt: -Infinity, gone: false });

function afterFailure(previous: LinkState, token: string, error: unknown, loaded: boolean): LinkState {
  const link = previous.token === token ? previous : working(token);
  // Only an answer with the wall itself proves that a link given up on works again.
  if (link.gone) return link;
  if (!isNotFound(error)) return working(token);
  const now = performance.now();
  // A refetch between two polls (a reported change, the window got the focus) is not another poll.
  if (now - link.missedAt < POLL_INTERVAL_MS / 2) return link;
  const misses = link.misses + 1;
  return { token, misses, missedAt: now, gone: !loaded || misses >= GONE_AFTER_POLLS };
}

/** The wall behind a public link, refetched whenever the server reports a change and on a slow timer. */
export function useWallSnapshot(token: string) {
  const queryClient = useQueryClient();
  const [link, setLink] = useState(() => working(token));

  const query = useQuery({
    queryKey: snapshotKey(token),
    queryFn: async () => {
      try {
        const snapshot = await getWallSnapshot(token);
        setLink(working(token));
        return snapshot;
      } catch (error) {
        const loaded = queryClient.getQueryData(snapshotKey(token)) !== undefined;
        setLink((previous) => afterFailure(previous, token, error, loaded));
        throw error;
      }
    },
    // Never stops: nobody is there to reload the page of an unattended wall.
    refetchInterval: POLL_INTERVAL_MS,
    refetchIntervalInBackground: true,
    // Asks even when the browser reports no network. The default pauses the query without an error, so a screen that lost
    // its own connection would show an old state without the offline icon. It turns off the refetch on reconnect.
    networkMode: 'always',
    refetchOnReconnect: true,
    retry: (failures, error) => !isNotFound(error) && failures < 3,
  });

  const gone = link.gone && link.token === token;
  const refresh = useCallback(
    () => void queryClient.invalidateQueries({ queryKey: snapshotKey(token) }),
    [queryClient, token],
  );
  useWallEvents(token, !gone, refresh);

  return { ...query, gone };
}
