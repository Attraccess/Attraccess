import { useNumberFormatter, useTranslations } from '@attraccess/plugins-frontend-ui';
import { HelperStatisticsDto, UsageStatisticsSummaryDto, UserSummaryDto } from '@attraccess/react-query-client';
import { HelpersTable } from './HelpersTable';
import { SelectionMode } from './selectionMode';
import { StatisticsSection } from './StatisticsSection';
import { StatTile } from './StatTile';
import de from './de.json';
import en from './en.json';
import { useHelperKeys } from './useHelperKeys';

interface EngagementSectionProps {
  mode: SelectionMode;
  summary: UsageStatisticsSummaryDto;
  helpers: HelperStatisticsDto[];
  nameOf: (user: UserSummaryDto) => string;
  hideNames: boolean;
  getRowHref?: (user: UserSummaryDto) => string | undefined;
}

/** Who gave introductions, supervised and maintained: one person's own figures, or a table of several people. */
export function EngagementSection(props: Readonly<EngagementSectionProps>) {
  const { mode, summary, ...table } = props;
  const { t } = useTranslations({ de, en });
  const formatNumber = useNumberFormatter();
  const keys = useHelperKeys();

  return (
    <StatisticsSection
      title={t('helpers.title')}
      description={t(
        (mode === 'one' ? 'helpers.ownDescription' : 'helpers.description') +
          (keys.includes('maintenances') ? '' : 'WithoutMaintenance'),
      )}
    >
      {mode === 'one' ? (
        <div className="grid grid-cols-2 gap-4 lg:grid-cols-3" data-cy="statistics-engagement">
          {keys.map((key) => (
            <StatTile key={key} label={t(`columns.${key}`)} value={formatNumber(summary[key])} />
          ))}
        </div>
      ) : (
        <HelpersTable {...table} />
      )}
    </StatisticsSection>
  );
}
