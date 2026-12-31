import { useNumberFormatter, useTranslations } from '@attraccess/plugins-frontend-ui';
import { CommunityComparisonDto } from '@attraccess/react-query-client';
import { StatisticsSection } from './StatisticsSection';
import { StatTile } from './StatTile';
import { useHours } from '../../hooks/useHours';
import de from './de.json';
import en from './en.json';

interface CommunitySectionProps {
  community: CommunityComparisonDto | null;
  /** The compared person has a session in the range. */
  hasSessions: boolean;
  isSelf: boolean;
  /** A resource, group or session length filter is set, which hides the comparison. */
  isFiltered: boolean;
}

/** How one person's usage compares with everybody else's, without naming anybody. */
export function CommunitySection({ community, hasSessions, isSelf, isFiltered }: Readonly<CommunitySectionProps>) {
  const { t } = useTranslations({ de, en });
  const formatNumber = useNumberFormatter();
  const formatHours = useHours();

  if (!community) {
    return (
      <StatisticsSection title={t('community.title')}>
        <p className="text-sm text-muted" data-cy="statistics-comparison-unavailable">
          {t(isFiltered ? 'community.filtered' : 'community.unavailable')}
        </p>
      </StatisticsSection>
    );
  }

  return (
    <StatisticsSection
      title={t('community.title')}
      description={t(isSelf ? 'community.description' : 'community.otherDescription')}
    >
      {hasSessions && (
        <p className="pb-4 font-medium" data-cy="statistics-comparison">
          {t(isSelf ? 'community.comparison' : 'community.otherComparison', {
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
