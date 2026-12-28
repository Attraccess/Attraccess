// Usage of all members and machines, for the yearly report and the members' meeting
import { DataTableLoadError, LabeledSwitch, useDataTableQuery, useTranslations } from '@attraccess/plugins-frontend-ui';
import { useGetUsageStatistics, useResourceGroupsGetMany } from '@attraccess/react-query-client';
import { Skeleton } from '@heroui/react';
import { useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { Select } from '../../components/select';
import { HelpersTable } from './HelpersTable';
import { LongestSessionsTable } from './LongestSessionsTable';
import { MembersTable } from './MembersTable';
import { MonthlyHoursChart } from './MonthlyHoursChart';
import { PeriodPicker } from './PeriodPicker';
import { ResourcesTable } from './ResourcesTable';
import { StatisticsHeader } from './StatisticsHeader';
import { StatisticsSection } from './StatisticsSection';
import { SummaryTiles } from './SummaryTiles';
import { useMemberName } from './useMemberName';
import { useStatisticsPeriod } from './useStatisticsPeriod';
import { WeekdayHourHeatmap } from './WeekdayHourHeatmap';
import de from './de.json';
import en from './en.json';

const ALL = 'all';
const MAX_SESSION_HOURS = ['24', '48', '72'];

export function WorkshopStatisticsPage() {
  const { t } = useTranslations({ de, en });
  const { period, range, query, setPeriod, setRange } = useStatisticsPeriod();
  const [searchParams, setSearchParams] = useSearchParams();
  const [hideNames, setHideNames] = useState(false);
  const groupsQuery = useResourceGroupsGetMany();
  const { data: groups } = groupsQuery;
  const groupParam = searchParams.get('group');
  const group = groups?.find(({ id }) => String(id) === groupParam);
  // Without the groups, a group in the URL cannot be applied: the figures of all machines would pass for the group's.
  const waitsForGroups = groupParam !== null && groups === undefined;
  const maxHours = MAX_SESSION_HOURS.find((hours) => hours === searchParams.get('maxHours'));
  const statisticsQuery = useGetUsageStatistics(
    { query: { ...query, resourceGroupId: group?.id, maxSessionHours: maxHours ? Number(maxHours) : undefined } },
    undefined,
    { enabled: !waitsForGroups },
  );
  const { data } = statisticsQuery;
  const { error } = useDataTableQuery(waitsForGroups ? groupsQuery : statisticsQuery, {
    errorMessage: { title: t('loadError') },
    resetKey: [query, group?.id, maxHours, waitsForGroups],
  });
  const nameOf = useMemberName(data, hideNames);

  const setFilter = (name: string, key: string) =>
    setSearchParams(
      (params) => {
        const next = new URLSearchParams(params);
        if (key === ALL) next.delete(name);
        else next.set(name, key);
        return next;
      },
      { replace: true },
    );

  return (
    <div className="mx-auto w-full max-w-5xl px-4 md:px-6 lg:px-8 py-6 flex flex-col gap-6">
      <StatisticsHeader subtitle={t('workshop.subtitle')} />
      <PeriodPicker period={period} range={range} onPeriodChange={setPeriod} onRangeChange={setRange}>
        <Select
          label={t('group.label')}
          value={group ? String(group.id) : ALL}
          onChange={(key) => setFilter('group', key)}
          items={[
            { key: ALL, label: t('group.all') },
            ...(groups ?? []).map(({ id, name }) => ({ key: String(id), label: name, textValue: name })),
          ]}
          className="w-full sm:w-56"
          data-cy="statistics-group"
        />
        <Select
          label={t('maxHours.label')}
          value={maxHours ?? ALL}
          onChange={(key) => setFilter('maxHours', key)}
          items={[
            { key: ALL, label: t('maxHours.all') },
            ...MAX_SESSION_HOURS.map((hours) => ({ key: hours, label: t('maxHours.upTo', { hours }) })),
          ]}
          className="w-full sm:w-56"
          data-cy="statistics-max-hours"
        />
        <LabeledSwitch isSelected={hideNames} onChange={setHideNames} data-cy="statistics-hide-names">
          {t('hideNames')}
        </LabeledSwitch>
      </PeriodPicker>
      {error && <DataTableLoadError error={error} data-cy="statistics" />}
      {!data && !error && <Skeleton className="h-64 w-full" />}
      {data && (
        <>
          <SummaryTiles summary={data.summary} />
          <StatisticsSection title={t('members.title')} description={t('members.description')}>
            <MembersTable members={data.members} nameOf={nameOf} />
          </StatisticsSection>
          <StatisticsSection title={t('longest.title')} description={t('longest.description')}>
            <LongestSessionsTable sessions={data.longestSessions} nameOf={nameOf} />
          </StatisticsSection>
          <StatisticsSection title={t('resources.title')}>
            <ResourcesTable title={t('resources.title')} resources={data.resources} showMembers />
          </StatisticsSection>
          <StatisticsSection title={t('months.title')}>
            <MonthlyHoursChart months={data.months} />
          </StatisticsSection>
          <StatisticsSection title={t('heatmap.title')} description={t('heatmap.description')}>
            <WeekdayHourHeatmap entries={data.weekdayHours} />
          </StatisticsSection>
          <StatisticsSection title={t('helpers.title')} description={t('helpers.description')}>
            <HelpersTable helpers={data.helpers} nameOf={nameOf} />
          </StatisticsSection>
        </>
      )}
    </div>
  );
}
