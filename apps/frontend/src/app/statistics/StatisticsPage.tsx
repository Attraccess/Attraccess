// Usage statistics of yourself, of selected members or of everybody
import { PageHeader, useDataTableQuery, useTranslations } from '@attraccess/plugins-frontend-ui';
import {
  DashboardPinItemType,
  StatisticsViewFiltersDto,
  useGetMyUsageStatistics,
  useGetUsageStatistics,
  useResourceGroupsGetMany,
} from '@attraccess/react-query-client';
import { FileSpreadsheetIcon } from 'lucide-react';
import { useLayoutEffect, useRef, useState } from 'react';
import { FocusAfterClose } from '../../components/FocusAfterClose';
import { useAuth } from '../../hooks/useAuth';
import { rangeToDateBounds } from '../csv-export/date-range-section/compute-range';
import { DashboardPinTargetContext } from '../dashboard/pinTarget';
import { boundsToSearch } from '../csv-export/range-search-params';
import { selectionModeOf } from './selectionMode';
import { PEOPLE_TABLE_SEARCH_PARAMS, selectionHref } from './filterParams';
import { StatisticsFigures } from './StatisticsFigures';
import { FilterBar } from './FilterBar';
import { SavedViews } from './SavedViews';
import { StatisticsStatus } from './StatisticsStatus';
import { useStatisticsFilters } from './useStatisticsFilters';
import { useStatisticsPeriod } from './useStatisticsPeriod';
import { useBarLayout } from './useBarLayout';
import { useStartView } from './useStartView';
import { useStatisticsViews } from './useStatisticsViews';
import { ViewNotices } from './ViewNotices';
import { filtersOf, sameFilters, STANDARD_FILTERS, viewIdOf, withFilters, withPeriod } from './viewFilters';
import { useNavigate, useSearchParams } from 'react-router-dom';
import de from './de.json';
import en from './en.json';

/** Calculating a year for everybody takes a moment, and the figures change only when a session ends. */
const QUERY_OPTIONS = { staleTime: 60_000, refetchOnWindowFocus: false };

export function StatisticsPage() {
  const { t } = useTranslations({ de, en });
  const navigate = useNavigate();
  const { user, hasPermission } = useAuth();
  const canSeeOthers = hasPermission('resources.reports.export');
  const ownId = user?.id ?? 0;
  const { period, range, query, setPeriod, setRange } = useStatisticsPeriod();
  const filters = useStatisticsFilters(canSeeOthers);
  const [hideNames, setHideNames] = useState(false);
  const filtersRef = useRef<HTMLDivElement>(null);
  const layout = useBarLayout(filtersRef);
  const [, setSearchParams] = useSearchParams();

  const views = useStatisticsViews();
  const startView = useStartView(views);
  const openViewId = viewIdOf(filters.searchParams);
  // While it waits the address does not have the filters of its view yet, so nothing may be compared or saved.
  const openView = startView.isWaiting ? undefined : views.data?.find((view) => view.id === openViewId);
  const shown = filtersOf(filters.searchParams);
  // Viewers who only see their own figures cannot choose people, so those make no difference to them.
  const applied = (given: StatisticsViewFiltersDto) => (canSeeOthers ? given : { ...given, userIds: [] });
  const current = applied(shown);
  const isChanged = !!openView && !sameFilters(current, applied(openView.filters));
  // Also closes an open view that is the standard.
  const canReset = filters.isInvalid || !!openView || !sameFilters(current, STANDARD_FILTERS);

  const userIds = canSeeOthers ? filters.userIds : [ownId];
  const mode = selectionModeOf(userIds);
  const isSelf = mode === 'one' && userIds[0] === ownId;

  const groupsQuery = useResourceGroupsGetMany();
  const groups = groupsQuery.data;
  // Without the groups, a group in the URL cannot be applied: the figures of all resources would pass for the group's.
  const waitsForGroups = filters.groupId !== undefined && groups === undefined;
  const isRequested = !filters.isInvalid && !waitsForGroups && !startView.isWaiting;
  const filterQuery = {
    ...query,
    resourceGroupId: filters.groupId,
    resourceIds: filters.resourceIds.length > 0 ? filters.resourceIds : undefined,
    maxSessionHours: filters.maxHours ? Number(filters.maxHours) : undefined,
  };

  const allQuery = useGetUsageStatistics(
    { query: { ...filterQuery, userIds: filters.userIds.length > 0 ? filters.userIds : undefined } },
    undefined,
    { ...QUERY_OPTIONS, enabled: canSeeOthers && isRequested },
  );
  const ownQuery = useGetMyUsageStatistics({ query: filterQuery }, undefined, {
    ...QUERY_OPTIONS,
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
      <DashboardPinTargetContext.Provider
        value={openView ? { itemType: DashboardPinItemType.STATISTICS_VIEW, itemId: String(openView.id) } : null}
      >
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
      </DashboardPinTargetContext.Provider>
      {/* A chosen row, and some of the controls, disappear with the selection they make. */}
      <FocusAfterClose
        key={[userIds, filters.resourceIds, hideNames, filters.isInvalid, canReset].join('|')}
        target={() => filtersRef.current}
      />
      <FilterBar
        layout={layout}
        barRef={filtersRef}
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
        onReset={canReset ? () => setSearchParams((params) => withFilters(params, STANDARD_FILTERS)) : undefined}
        savedViews={
          <SavedViews
            layout={layout}
            views={views}
            openView={openView}
            isChanged={isChanged}
            current={current}
            isSaveDisabled={filters.isInvalid || startView.isWaiting}
            canSeeOthers={canSeeOthers}
            hideNames={hideNames}
            knownResources={data?.resources}
          />
        }
      />
      <ViewNotices
        openView={openView}
        userIds={filters.userIds}
        resourceIds={filters.resourceIds}
        groupId={filters.groupId}
        groups={groups}
        knownResources={data?.resources}
        canSeeOthers={canSeeOthers}
        hasViewFailed={startView.hasFailed}
        isViewGone={startView.isViewGone}
      />
      <StatisticsStatus
        isInvalid={filters.isInvalid}
        onRemoveInvalid={filters.removeInvalid}
        error={error}
        hasData={!!data}
      />
      {data && (
        <StatisticsFigures
          data={data}
          mode={mode}
          isSelf={isSelf}
          hideNames={hideNames}
          isFiltered={filters.isFiltered}
          hasOneResource={filters.resourceIds.length === 1}
          hasChosenResources={filters.hasChosenResources}
          userHref={
            canSeeOthers && !hideNames
              ? (id) => selectionHref(withPeriod(filters.searchParams), 'users', id)
              : undefined
          }
          resourceHref={(id) => selectionHref(withPeriod(filters.searchParams), 'resources', id)}
        />
      )}
    </div>
  );
}
