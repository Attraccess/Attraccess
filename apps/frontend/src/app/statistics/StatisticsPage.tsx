// Usage statistics of yourself, of selected members or of everybody
import {
  DataTableLoadError,
  PageHeader,
  StatusAlert,
  Button,
  useDataTableQuery,
  useTranslations,
} from '@attraccess/plugins-frontend-ui';
import {
  useGetMyUsageStatistics,
  useGetUsageStatistics,
  useResourceGroupsGetMany,
} from '@attraccess/react-query-client';
import { Skeleton } from '@heroui/react';
import { FileSpreadsheetIcon } from 'lucide-react';
import { useLayoutEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useAuth } from '../../hooks/useAuth';
import { rangeToDateBounds } from '../csv-export/date-range-section/compute-range';
import { boundsToSearch } from '../csv-export/range-search-params';
import { selectionModeOf } from './selectionMode';
import { PEOPLE_TABLE_SEARCH_PARAMS, selectionHref } from './filterParams';
import { StatisticsFigures } from './StatisticsFigures';
import { StatisticsFilters } from './StatisticsFilters';
import { useStatisticsFilters } from './useStatisticsFilters';
import { useStatisticsPeriod } from './useStatisticsPeriod';
import de from './de.json';
import en from './en.json';

export function StatisticsPage() {
  const { t } = useTranslations({ de, en });
  const navigate = useNavigate();
  const { user, hasPermission } = useAuth();
  const canSeeOthers = hasPermission('resources.reports.export');
  const ownId = user?.id ?? 0;
  const { period, range, query, setPeriod, setRange } = useStatisticsPeriod();
  const filters = useStatisticsFilters(canSeeOthers);
  const [hideNames, setHideNames] = useState(false);

  const userIds = canSeeOthers ? filters.userIds : [ownId];
  const mode = selectionModeOf(userIds);
  const isSelf = mode === 'one' && userIds[0] === ownId;

  const groupsQuery = useResourceGroupsGetMany();
  const groups = groupsQuery.data;
  // Without the groups, a group in the URL cannot be applied: the figures of all resources would pass for the group's.
  const waitsForGroups = filters.groupId !== undefined && groups === undefined;
  const isRequested = !filters.isInvalid && !waitsForGroups;
  const filterQuery = {
    ...query,
    resourceGroupId: filters.groupId,
    resourceIds: filters.resourceIds.length > 0 ? filters.resourceIds : undefined,
    maxSessionHours: filters.maxHours ? Number(filters.maxHours) : undefined,
  };

  const allQuery = useGetUsageStatistics(
    { query: { ...filterQuery, userIds: filters.userIds.length > 0 ? filters.userIds : undefined } },
    undefined,
    { enabled: canSeeOthers && isRequested },
  );
  const ownQuery = useGetMyUsageStatistics({ query: filterQuery }, undefined, {
    enabled: !canSeeOthers && isRequested,
  });
  const statisticsQuery = canSeeOthers ? allQuery : ownQuery;
  const data = isRequested ? statisticsQuery.data : undefined;
  const { error } = useDataTableQuery(waitsForGroups ? groupsQuery : statisticsQuery, {
    errorMessage: { title: t('loadError') },
    resetKey: [canSeeOthers, filterQuery, filters.userIds, waitsForGroups],
  });

  // A name typed into the search of a table of people would stay visible, also after going back in the history. While
  // names are hidden those tables keep their view under another prefix, so these can be removed whenever they show up.
  const hasNameSearch = PEOPLE_TABLE_SEARCH_PARAMS.some((name) => filters.searchParams.has(name));
  const { clearParams } = filters;
  useLayoutEffect(() => {
    if (hideNames && hasNameSearch) clearParams(...PEOPLE_TABLE_SEARCH_PARAMS);
  }, [hideNames, hasNameSearch, clearParams]);
  const subtitle = !canSeeOthers || isSelf ? 'own' : mode === 'one' ? 'onePerson' : mode;

  return (
    <div className="mx-auto w-full max-w-5xl px-4 md:px-6 lg:px-8 py-6 flex flex-col gap-6">
      <PageHeader
        title={t('title')}
        subtitle={t(`subtitle.${subtitle}`)}
        noMargin
        actions={[
          {
            key: 'csv-export',
            label: t('csvExport'),
            icon: <FileSpreadsheetIcon />,
            isHidden: !canSeeOthers,
            onPress: () => navigate(`/csv-export?${boundsToSearch(rangeToDateBounds(range, new Date()))}`),
          },
        ]}
      />
      <StatisticsFilters
        period={period}
        range={range}
        onPeriodChange={setPeriod}
        onRangeChange={setRange}
        people={canSeeOthers ? { userIds: filters.userIds, ownId, onChange: filters.setUserIds } : undefined}
        resourceIds={filters.resourceIds}
        onResourcesChange={filters.setResourceIds}
        knownResources={data?.resources}
        groups={groups}
        groupId={filters.groupId}
        onGroupChange={filters.setGroup}
        maxHours={filters.maxHours}
        onMaxHoursChange={filters.setMaxHours}
        hideNames={hideNames}
        // Stays while names are hidden, so that one person's page does not show them without a way to see why.
        onHideNamesChange={canSeeOthers && (mode !== 'one' || hideNames) ? setHideNames : undefined}
      />
      {filters.isInvalid && (
        <div className="flex flex-col items-start gap-2">
          <StatusAlert status="warning" title={t('invalidFilter.title')}>
            {t('invalidFilter.description')}
          </StatusAlert>
          <Button variant="secondary" onPress={filters.removeInvalid} data-cy="statistics-remove-invalid">
            {t('invalidFilter.remove')}
          </Button>
        </div>
      )}
      {!filters.isInvalid && error && <DataTableLoadError error={error} data-cy="statistics" />}
      {!filters.isInvalid && !data && !error && <Skeleton className="h-64 w-full" />}
      {data && (
        <StatisticsFigures
          data={data}
          mode={mode}
          isSelf={isSelf}
          hideNames={hideNames}
          isFiltered={filters.groupId !== undefined || filters.resourceIds.length > 0 || filters.maxHours !== undefined}
          hasOneResource={filters.resourceIds.length === 1}
          userHref={canSeeOthers && !hideNames ? (id) => selectionHref(filters.searchParams, 'users', id) : undefined}
          resourceHref={(id) => selectionHref(filters.searchParams, 'resources', id)}
        />
      )}
    </div>
  );
}
