// The signed-in member's own usage, compared with the anonymous community
import {
  DataTableLoadError,
  useDataTableQuery,
  useNumberFormatter,
  useTranslations,
} from '@attraccess/plugins-frontend-ui';
import { useGetMyUsageStatistics } from '@attraccess/react-query-client';
import { Skeleton } from '@heroui/react';
import { CommunitySection } from './CommunitySection';
import { MonthlyHoursChart } from './MonthlyHoursChart';
import { PeriodPicker } from './PeriodPicker';
import { ResourcesTable } from './ResourcesTable';
import { StatisticsHeader } from './StatisticsHeader';
import { StatisticsSection } from './StatisticsSection';
import { StatTile } from './StatTile';
import { useHours } from './useHours';
import { useStatisticsPeriod } from './useStatisticsPeriod';
import de from './de.json';
import en from './en.json';

export function MyStatisticsPage() {
  const { t } = useTranslations({ de, en });
  const formatNumber = useNumberFormatter();
  const formatHours = useHours();
  const { period, range, query, setPeriod, setRange } = useStatisticsPeriod();
  const statisticsQuery = useGetMyUsageStatistics({ query });
  const { data } = statisticsQuery;
  const { error } = useDataTableQuery(statisticsQuery, {
    errorMessage: { title: t('loadError') },
    resetKey: query,
  });

  return (
    <div className="mx-auto w-full max-w-5xl px-4 md:px-6 lg:px-8 py-6 flex flex-col gap-6">
      <StatisticsHeader subtitle={t('mine.subtitle')} />
      <PeriodPicker period={period} range={range} onPeriodChange={setPeriod} onRangeChange={setRange} />
      {error && <DataTableLoadError error={error} data-cy="statistics" />}
      {!data && !error && <Skeleton className="h-64 w-full" />}
      {data && (
        <>
          <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
            <StatTile label={t('columns.hours')} value={formatHours(data.minutes)} />
            <StatTile label={t('columns.sessions')} value={formatNumber(data.sessions)} />
            <StatTile label={t('columns.activeDays')} value={formatNumber(data.activeDays)} />
            <StatTile label={t('columns.longestSession')} value={formatHours(data.longestSessionMinutes)} />
          </div>
          <CommunitySection statistics={data} />
          <StatisticsSection title={t('months.title')}>
            <MonthlyHoursChart months={data.months} />
          </StatisticsSection>
          <StatisticsSection title={t('mine.resources')}>
            <ResourcesTable title={t('mine.resources')} resources={data.resources} />
          </StatisticsSection>
        </>
      )}
    </div>
  );
}
