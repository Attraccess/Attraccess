import { useNumberFormatter, useTranslations } from '@attraccess/plugins-frontend-ui';
import { MyUsageStatisticsDto } from '@attraccess/react-query-client';
import { StatisticsSection } from './StatisticsSection';
import { StatTile } from './StatTile';
import { useHours } from './useHours';
import de from './de.json';
import en from './en.json';

/** How the member's usage compares with everybody else's, without naming anybody. */
export function CommunitySection({ statistics }: Readonly<{ statistics: MyUsageStatisticsDto }>) {
  const { t } = useTranslations({ de, en });
  const formatNumber = useNumberFormatter();
  const formatHours = useHours();
  const { community, sessions } = statistics;

  if (!community) {
    return (
      <StatisticsSection title={t('community.title')}>
        <p className="text-sm text-muted">{t('community.unavailable')}</p>
      </StatisticsSection>
    );
  }

  return (
    <StatisticsSection title={t('community.title')} description={t('community.description')}>
      {sessions > 0 && (
        <p className="pb-4 font-medium" data-cy="statistics-comparison">
          {t('community.comparison', {
            hours: community.moreMinutesThanPercent,
            sessions: community.moreSessionsThanPercent,
          })}
        </p>
      )}
      <div className="grid grid-cols-2 gap-4 lg:grid-cols-3">
        <StatTile label={t('summary.activeMembers')} value={`${formatNumber(community.activeMembersAtLeast)}+`} />
        <StatTile label={t('community.medianHours')} value={formatHours(community.medianMinutes)} />
        <StatTile label={t('community.medianSessions')} value={formatNumber(community.medianSessions)} />
      </div>
    </StatisticsSection>
  );
}
