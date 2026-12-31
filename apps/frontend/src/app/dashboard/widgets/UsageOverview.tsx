import { Link } from '@heroui/react';
import type { DashboardWidgetSize } from '@attraccess/plugins-frontend-sdk';
import { useNumberFormatter, useTranslations } from '@attraccess/plugins-frontend-ui';
import {
  PaginatedResourceResponseDto,
  useGetAllResources,
  UsageOverviewDto,
  UsageStatisticsPeriodDto,
} from '@attraccess/react-query-client';
import { useHours } from '../../../hooks/useHours';
import { BigNumber, WidgetList } from './widgetParts';
import de from './de.json';
import en from './en.json';

interface UsageOverviewProps {
  overview: UsageOverviewDto;
  size: DashboardWidgetSize;
  /** Adds how many people were active, for the usage of everybody. */
  showMembers?: boolean;
}

/**
 * Hours and sessions of today and this year. A small tile leads with the year and adds today below; a large one lists
 * the most used resources of the year.
 */
export function UsageOverview({ overview, size, showMembers }: Readonly<UsageOverviewProps>) {
  const { t } = useTranslations({ en, de });
  const formatHours = useHours();
  const formatNumber = useNumberFormatter();
  const { today, year, topResources } = overview;
  // Somebody can have used a resource they may not open: the list names the ones they may.
  const ids = topResources.map((resource) => resource.resourceId);
  const { data: openable } = useGetAllResources({ query: { ids, limit: ids.length } }, undefined, {
    enabled: size === 'large' && ids.length > 0,
  });
  const openableIds = new Set((openable as PaginatedResourceResponseDto | undefined)?.data.map(({ id }) => id));

  if (size === 'small') {
    return (
      <div className="flex min-w-0 flex-col gap-1">
        <BigNumber value={formatHours(year.minutes)} label={t('usage.year')} data-cy="dashboard-usage-year" />
        <span className="truncate text-xs text-muted">
          {t('usage.todayHours', { hours: formatHours(today.minutes) })}
        </span>
      </div>
    );
  }

  const period = (label: string, { sessions, minutes, activeMembers }: UsageStatisticsPeriodDto, dataCy: string) => (
    <div className="flex min-w-0 flex-col">
      <span className="truncate text-sm">{label}</span>
      <BigNumber
        value={formatHours(minutes)}
        label={t('usage.sessions', { count: sessions, formattedCount: formatNumber(sessions) })}
        data-cy={dataCy}
      />
      {showMembers && (
        <span className="truncate text-xs text-muted">
          {t('usage.members', { count: activeMembers, formattedCount: formatNumber(activeMembers) })}
        </span>
      )}
    </div>
  );

  return (
    <div className="flex min-w-0 flex-col gap-4">
      <div className="grid grid-cols-2 gap-2">
        {period(t('usage.today'), today, 'dashboard-usage-today')}
        {period(t('usage.year'), year, 'dashboard-usage-year')}
      </div>
      {size === 'large' && topResources.length > 0 && (
        <div className="flex min-w-0 flex-col gap-1">
          <span className="text-xs text-muted">{t('usage.topResources')}</span>
          <WidgetList>
            {topResources.map((resource) => (
              <li
                key={resource.resourceId}
                className="flex min-w-0 items-center justify-between gap-2 text-sm"
                data-cy="dashboard-usage-resource"
              >
                {openableIds.has(resource.resourceId) ? (
                  <Link href={`/resources/${resource.resourceId}`} className="block min-w-0 truncate leading-tight">
                    {resource.resourceName}
                  </Link>
                ) : (
                  <span className="min-w-0 truncate">{resource.resourceName}</span>
                )}
                <span className="shrink-0 tabular-nums">{formatHours(resource.minutes)}</span>
              </li>
            ))}
          </WidgetList>
        </div>
      )}
    </div>
  );
}
