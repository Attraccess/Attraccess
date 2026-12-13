import { useEffect, useMemo, useRef } from 'react';
import { Link } from '@heroui/react';
import { formatUserDisplayName } from '@attraccess/shared';
import { useQueryClient } from '@tanstack/react-query';
import type { DashboardWidgetRenderProps } from '@attraccess/plugins-frontend-sdk';
import { GrowRow, useLeavingItems, useTranslations } from '@attraccess/plugins-frontend-ui';
import {
  Resource,
  useGetAllResourcesInUse,
  UseGetAllResourcesInUseKeyFn,
  useResourceUsageGetActiveSession,
  UseResourceUsageGetActiveSessionKeyFn,
} from '@attraccess/react-query-client';
import { useResourcesStatusLive } from '../../../utils/live-updates/useResourcesStatusLive';
import { SESSION_EVENTS } from '../../resources/usage/sessionEvents';
import { SessionTimer } from '../../resources/usage/components/SessionTimer';
import { BigNumber, itemsPerSize, MoreLink, WidgetEmpty, WidgetError, WidgetList, WidgetLoading } from './widgetParts';
import de from './de.json';
import en from './en.json';
import { sessionStartOf } from '../../resources/usage/sessionDuration';

const ROWS_PER_SIZE = { medium: 3, large: 7 };
// The list topic refreshes the list within moments; the poll only covers a missed event.
const REFRESH_INTERVAL_MS = 30_000;
// Every viewer gets each event at once, so each waits a random moment before refreshing the list, spreading the
// requests. Events within that wait share the one refresh, which keeps a new busy resource within about 2 s.
const LIST_REFRESH_MIN_MS = 300;
const LIST_REFRESH_JITTER_MS = 1_200;

/** One busy resource: its name, the user when the API shares who it is, and how long it has been running. */
function InUseRow({
  resource,
  leaving,
  entering,
}: Readonly<{ resource: Resource; leaving: boolean; entering: boolean }>) {
  // The in-use list carries no session details; the active session read does.
  const { data: activeSession } = useResourceUsageGetActiveSession({ path: { resourceId: resource.id } });
  const usage = activeSession?.usages?.[0] ?? activeSession?.usage;
  const userName = usage?.user ? formatUserDisplayName(usage.user) : undefined;

  return (
    <GrowRow
      leaving={leaving}
      entering={entering}
      className="flex min-w-0 items-center justify-between gap-2 py-0.5"
      data-cy="dashboard-in-use-row"
    >
      <span className="flex min-w-0 flex-col">
        <Link href={`/resources/${resource.id}`} className="block min-w-0 max-w-full truncate text-sm leading-tight">
          {resource.name}
        </Link>
        {userName && <span className="truncate text-xs text-muted">{userName}</span>}
      </span>
      {usage && (
        <span className="shrink-0">
          <SessionTimer startTime={sessionStartOf(usage)} variant="compact" />
        </span>
      )}
    </GrowRow>
  );
}

/** Which resources are busy right now, as far as the user may see their activity. */
export function ResourcesInUseWidget({ size, isPreview }: Readonly<DashboardWidgetRenderProps>) {
  const { t } = useTranslations({ en, de });
  const queryClient = useQueryClient();
  const listRefresh = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  useEffect(() => () => clearTimeout(listRefresh.current), []);
  // One list-level subscription instead of one per row: a session started on a resource not listed yet shows up
  // within a moment, and ended ones leave.
  useResourcesStatusLive({
    enabled: !isPreview,
    onEvent: (event) => {
      if (!SESSION_EVENTS.has(event.eventType)) return;
      void queryClient.invalidateQueries(
        { queryKey: UseResourceUsageGetActiveSessionKeyFn({ path: { resourceId: event.resourceId } }) },
        { cancelRefetch: false },
      );
      if (listRefresh.current !== undefined) return;
      listRefresh.current = setTimeout(
        () => {
          listRefresh.current = undefined;
          void queryClient.invalidateQueries({ queryKey: UseGetAllResourcesInUseKeyFn() }, { cancelRefetch: false });
        },
        LIST_REFRESH_MIN_MS + Math.random() * LIST_REFRESH_JITTER_MS,
      );
    },
  });
  // The dashboard tile refreshes the shared list; a gallery preview polling too would double the requests.
  const { data, isPending, isError } = useGetAllResourcesInUse({}, undefined, {
    refetchInterval: isPreview ? false : REFRESH_INTERVAL_MS,
  });

  const limit = itemsPerSize(size, ROWS_PER_SIZE);
  const visible = useMemo(() => data?.slice(0, limit), [data, limit]);
  const shown = useLeavingItems(visible, (resource) => resource.id);

  if (isPending) return <WidgetLoading />;
  if (isError || !data) return <WidgetError title={t('loadError')} />;
  if (size === 'small') {
    return <BigNumber value={data.length} label={t('resources-in-use.countLabel')} data-cy="dashboard-in-use-count" />;
  }
  if (shown.length === 0) return <WidgetEmpty>{t('resources-in-use.empty')}</WidgetEmpty>;

  return (
    <div className="flex min-w-0 flex-col gap-1">
      <WidgetList tight>
        {shown.map(({ key, item, leaving, entering }) => (
          <InUseRow key={key} resource={item} leaving={leaving} entering={entering} />
        ))}
      </WidgetList>
      {size === 'large' && <MoreLink count={data.length - (visible?.length ?? 0)} href="/resources" />}
    </div>
  );
}
