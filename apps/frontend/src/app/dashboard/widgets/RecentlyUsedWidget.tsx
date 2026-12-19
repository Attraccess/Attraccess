import { useCallback, useEffect, useMemo, useRef } from 'react';
import { Link } from '@heroui/react';
import { useQueryClient } from '@tanstack/react-query';
import type { DashboardWidgetRenderProps } from '@attraccess/plugins-frontend-sdk';
import { useLeavingItems, useNow, useTranslations } from '@attraccess/plugins-frontend-ui';
import { NetworkRestrictedAction } from '@attraccess/application-models';
import { useGetRecentlyUsedResources, UseGetRecentlyUsedResourcesKeyFn } from '@attraccess/react-query-client';
import { NetworkRestrictedHint } from '../../../components/networkRestriction/NetworkRestrictedHint';
import { useResourcesStatusLive } from '../../../utils/live-updates/useResourcesStatusLive';
import { mySessionsQueryKey } from '../../resourceOverview/activeUsageSessionsBanner/mySessionsQuery';
import { SESSION_EVENTS } from '../../resources/usage/sessionEvents';
import { RecentlyUsedRow } from './RecentlyUsedRow';
import { itemsPerSize, WidgetEmpty, WidgetError, WidgetList, WidgetLoading } from './widgetParts';
import de from './de.json';
import en from './en.json';

const ROWS_PER_SIZE = { small: 1, medium: 3, large: 7 };
/** Every size reads the same list, so one cache entry serves all tiles. */
const FETCHED_ROWS = 7;
// A start elsewhere (a reader, another tab) shows within a minute; a session event of a listed resource refreshes sooner.
const REFRESH_INTERVAL_MS = 60_000;
// Every viewer of a busy machine gets its events at once, so each waits a random moment before refreshing, spreading
// the requests (as "In use now" does). Events within that wait share the one refresh.
const EVENT_REFRESH_MIN_MS = 500;
const EVENT_REFRESH_JITTER_MS = 1_000;
const CLOCK_TICK_MS = 60_000;

/**
 * The resources the user used last, newest first: 1 on small tiles, 3 on medium and 7 on large. One tap on a name
 * opens the resource; where the user may start a machine right now, Start runs the start flow of the resource page
 * without leaving the dashboard.
 */
export function RecentlyUsedWidget(props: Readonly<DashboardWidgetRenderProps>) {
  const { size, isPreview } = props;
  const { t } = useTranslations({ en, de });
  const queryClient = useQueryClient();
  const { data, isPending, isError } = useGetRecentlyUsedResources({ query: { limit: FETCHED_ROWS } }, undefined, {
    refetchInterval: isPreview ? false : REFRESH_INTERVAL_MS,
  });
  const limit = itemsPerSize(size, ROWS_PER_SIZE);
  const visible = useMemo(() => data?.slice(0, limit), [data, limit]);
  const rows = useLeavingItems(visible, (entry) => entry.resource.id);
  const now = useNow(CLOCK_TICK_MS);
  // The hint explains a disabled Start, so it shows only where a row offers one.
  const offersStart = visible?.some((entry) => entry.canStart && !entry.inUseByMe) ?? false;

  const refresh = useCallback(() => {
    void queryClient.invalidateQueries(
      { queryKey: UseGetRecentlyUsedResourcesKeyFn({ query: { limit: FETCHED_ROWS } }) },
      { cancelRefetch: false },
    );
  }, [queryClient]);

  // The list reorders after a start, whether it came from here or from a reader. Events of listed resources only, in
  // one debounced refresh: no per-row polling.
  const listedIds = useMemo(() => new Set(data?.map((entry) => entry.resource.id)), [data]);
  const pending = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  useEffect(() => () => clearTimeout(pending.current), []);
  useResourcesStatusLive({
    enabled: !isPreview,
    onEvent: (event) => {
      if (!SESSION_EVENTS.has(event.eventType) || !listedIds.has(event.resourceId) || pending.current !== undefined)
        return;
      pending.current = setTimeout(
        () => {
          pending.current = undefined;
          refresh();
        },
        EVENT_REFRESH_MIN_MS + Math.random() * EVENT_REFRESH_JITTER_MS,
      );
    },
  });

  // The start flow refreshes the machine's own session; the list and My sessions are the dashboard's.
  const onStarted = useCallback(() => {
    refresh();
    void queryClient.invalidateQueries({ queryKey: mySessionsQueryKey(), exact: true });
  }, [queryClient, refresh]);

  if (isPending) return <WidgetLoading />;
  if (isError || !data) return <WidgetError title={t('loadError')} />;
  if (data.length === 0 && rows.length === 0) {
    return (
      <div className="flex flex-col items-start gap-2">
        <WidgetEmpty>{t('recently-used.empty')}</WidgetEmpty>
        <Link href="/resources" className="text-sm" data-cy="dashboard-recently-used-browse">
          {t('recently-used.browse')}
        </Link>
      </div>
    );
  }

  return (
    <div className="flex min-w-0 flex-col gap-1">
      <WidgetList tight>
        {rows.map(({ key, item, leaving, entering }) => (
          <RecentlyUsedRow
            key={key}
            entry={item}
            leaving={leaving}
            entering={entering}
            {...props}
            now={now}
            onStarted={onStarted}
            onStartFailed={refresh}
          />
        ))}
      </WidgetList>
      {offersStart && <NetworkRestrictedHint actions={NetworkRestrictedAction.UsageStart} />}
    </div>
  );
}
