import { useTranslations } from '@attraccess/plugins-frontend-ui';
import { UsageStatisticsDto, UserSummaryDto } from '@attraccess/react-query-client';
import { CommunitySection } from './CommunitySection';
import { EngagementSection } from './EngagementSection';
import { LongestSessionsTable } from './LongestSessionsTable';
import { MembersTable } from './MembersTable';
import { MonthlyHoursChart } from './MonthlyHoursChart';
import { ResourcesTable } from './ResourcesTable';
import { SelectionMode } from './selectionMode';
import { StatisticsSection } from './StatisticsSection';
import { SummaryTiles } from './SummaryTiles';
import { useMemberName } from './useMemberName';
import { WeekdayHourHeatmap } from './WeekdayHourHeatmap';
import de from './de.json';
import en from './en.json';

interface StatisticsFiguresProps {
  data: UsageStatisticsDto;
  mode: SelectionMode;
  isSelf: boolean;
  hideNames: boolean;
  /** A resource, group or session length filter is set. */
  isFiltered: boolean;
  hasOneResource: boolean;
  /** Resources or a group are chosen. */
  hasChosenResources: boolean;
  /** Where a click on a person or resource leads; undefined rows are not clickable. */
  userHref?: (userId: number) => string;
  resourceHref: (resourceId: number) => string;
}

export function StatisticsFigures(props: Readonly<StatisticsFiguresProps>) {
  const { data, mode, hideNames, hasOneResource, userHref } = props;
  const { t } = useTranslations({ de, en });
  const nameOf = useMemberName(data, hideNames);
  const personHref = userHref && ((user: UserSummaryDto) => userHref(user.id));
  const membersTitle = t(mode === 'everyone' ? 'members.title' : 'members.selectedTitle');
  const resourcesTitle = t(mode === 'one' && props.isSelf ? 'resources.own' : 'resources.title');

  return (
    <>
      <SummaryTiles
        summary={data.summary}
        mode={mode}
        showResourcesUsed={!hasOneResource}
        hasChosenResources={props.hasChosenResources}
      />
      {/* An account that does not exist is not listed, and there is nobody to compare. */}
      {mode === 'one' && data.members.length > 0 && (
        <CommunitySection
          community={data.community}
          hasSessions={data.summary.sessions > 0}
          isSelf={props.isSelf}
          isFiltered={props.isFiltered}
        />
      )}
      {mode !== 'one' && (
        <StatisticsSection
          title={membersTitle}
          // Only clickable rows are offered for a click.
          description={t(userHref ? 'members.description' : 'members.sortDescription')}
        >
          <MembersTable
            title={membersTitle}
            members={data.members}
            nameOf={nameOf}
            hideNames={hideNames}
            getRowHref={personHref}
          />
        </StatisticsSection>
      )}
      <StatisticsSection title={t('longest.title')} description={t('longest.description')}>
        <LongestSessionsTable sessions={data.longestSessions} nameOf={nameOf} showMember={mode !== 'one'} />
      </StatisticsSection>
      {!hasOneResource && (
        <StatisticsSection title={resourcesTitle}>
          <ResourcesTable
            title={resourcesTitle}
            resources={data.resources}
            showMembers={mode !== 'one'}
            getRowHref={props.resourceHref}
          />
        </StatisticsSection>
      )}
      <StatisticsSection title={t('months.title')}>
        <MonthlyHoursChart months={data.months} />
      </StatisticsSection>
      <StatisticsSection title={t('heatmap.title')} description={t('heatmap.description')}>
        <WeekdayHourHeatmap entries={data.weekdayHours} />
      </StatisticsSection>
      <EngagementSection
        mode={mode}
        summary={data.summary}
        helpers={data.helpers}
        nameOf={nameOf}
        hideNames={hideNames}
        getRowHref={personHref}
      />
    </>
  );
}
