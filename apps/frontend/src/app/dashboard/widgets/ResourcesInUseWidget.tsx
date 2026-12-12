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
// The list topic refreshes the list at once; the poll only covers a missed event.
const REFRESH_INTERVAL_MS = 30_000;

/** One busy resource: its name, the user when the API shares who it is, and how long it has been running. */
function InUseRow({ resource, leaving }: Readonly<{ resource: Resource; leaving: boolean }>) {
  // The in-use list carries no session details; the active session read does.
  const { data: activeSession } = useResourceUsageGetActiveSession({ path: { resourceId: resource.id } });
  const usage = activeSession?.usages?.[0] ?? activeSession?.usage;
  const userName = usage?.user ? formatUserDisplayName(usage.user) : undefined;

  return (
    <GrowRow
      leaving={leaving}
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
  // One list-level subscription instead of one per row: a session started on a resource not listed yet shows up
  // within a moment, and ended ones leave.
  useResourcesStatusLive({
    enabled: !isPreview,
    onEvent: (event) => {
      if (!SESSION_EVENTS.has(event.eventType)) return;
      void queryClient.invalidateQueries({ queryKey: UseGetAllResourcesInUseKeyFn() });
      void queryClient.invalidateQueries({
        queryKey: UseResourceUsageGetActiveSessionKeyFn({ path: { resourceId: event.resourceId } }),
      });
    },
  });
  // The dashboard tile refreshes the shared list; a gallery preview polling too would double the requests.
  const { data, isPending, isError } = useGetAllResourcesInUse({}, undefined, {
    refetchInterval: isPreview ? false : REFRESH_INTERVAL_MS,
  });

  const shown = useLeavingItems(
    data ? data.slice(0, itemsPerSize(size, ROWS_PER_SIZE)) : [],
    (resource) => resource.id,
  );

  if (isPending) return <WidgetLoading />;
  if (isError || !data) return <WidgetError title={t('loadError')} />;
  if (size === 'small') {
    return <BigNumber value={data.length} label={t('resources-in-use.countLabel')} data-cy="dashboard-in-use-count" />;
  }
  if (shown.length === 0) return <WidgetEmpty>{t('resources-in-use.empty')}</WidgetEmpty>;

  return (
    <div className="flex min-w-0 flex-col gap-1">
      <WidgetList tight>
        {shown.map(({ item, leaving }) => (
          <InUseRow key={item.id} resource={item} leaving={leaving} />
        ))}
      </WidgetList>
      {size === 'large' && (
        <MoreLink count={data.length - shown.filter((row) => !row.leaving).length} href="/resources" />
      )}
    </div>
  );
}
