import { useNumberFormatter, useTranslations } from '@attraccess/plugins-frontend-ui';
import { UsageStatisticsSummaryDto } from '@attraccess/react-query-client';
import { StatTile } from './StatTile';
import { useHours } from './useHours';
import de from './de.json';
import en from './en.json';

export function SummaryTiles({ summary }: Readonly<{ summary: UsageStatisticsSummaryDto }>) {
  const { t } = useTranslations({ de, en });
  const formatNumber = useNumberFormatter();
  const formatHours = useHours();
  const before = (value: string) => t('summary.previous', { value });

  return (
    <div className="grid grid-cols-2 gap-4 lg:grid-cols-4" data-cy="statistics-summary">
      <StatTile
        label={t('columns.hours')}
        value={formatHours(summary.minutes)}
        hint={before(formatHours(summary.previous.minutes))}
      />
      <StatTile
        label={t('columns.sessions')}
        value={formatNumber(summary.sessions)}
        hint={before(formatNumber(summary.previous.sessions))}
      />
      <StatTile
        label={t('summary.activeMembers')}
        value={formatNumber(summary.activeMembers)}
        hint={before(formatNumber(summary.previous.activeMembers))}
      />
      <StatTile
        label={t('summary.newcomers')}
        value={formatNumber(summary.newcomers)}
        hint={t('summary.newcomersHint')}
      />
      <StatTile label={t('summary.resourcesUsed')} value={formatNumber(summary.resourcesUsed)} />
      <StatTile label={t('columns.introductions')} value={formatNumber(summary.introductions)} />
      <StatTile label={t('columns.maintenances')} value={formatNumber(summary.maintenances)} />
    </div>
  );
}
