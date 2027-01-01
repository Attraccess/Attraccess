import { useNumberFormatter, useTranslations } from '@attraccess/plugins-frontend-ui';
import { UsageStatisticsSummaryDto } from '@attraccess/react-query-client';
import { SelectionMode } from './selectionMode';
import { StatTile } from './StatTile';
import { useHours } from '../../hooks/useHours';
import de from './de.json';
import en from './en.json';
import { useModuleLicense } from '../../components/licenseRefusal/useModuleLicense';

interface SummaryTilesProps {
  summary: UsageStatisticsSummaryDto;
  mode: SelectionMode;
  /** With exactly one resource selected there is nothing to count. */
  showResourcesUsed: boolean;
  hasChosenResources: boolean;
}

export function SummaryTiles(props: Readonly<SummaryTilesProps>) {
  const { summary, mode, showResourcesUsed, hasChosenResources } = props;
  const { t } = useTranslations({ de, en });
  const formatNumber = useNumberFormatter();
  const formatHours = useHours();
  const hasMaintenance = useModuleLicense('maintenance').status === 'licensed';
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
      {mode !== 'one' && (
        <StatTile
          label={t('summary.activeMembers')}
          value={formatNumber(summary.activeMembers)}
          hint={before(formatNumber(summary.previous.activeMembers))}
        />
      )}
      {mode === 'everyone' && (
        <StatTile
          label={t('summary.newcomers')}
          value={formatNumber(summary.newcomers ?? 0)}
          hint={t(hasChosenResources ? 'summary.newcomersFilteredHint' : 'summary.newcomersHint')}
        />
      )}
      {showResourcesUsed && <StatTile label={t('summary.resourcesUsed')} value={formatNumber(summary.resourcesUsed)} />}
      {mode === 'one' ? (
        <>
          <StatTile label={t('columns.activeDays')} value={formatNumber(summary.activeDays)} />
          <StatTile label={t('columns.longestSession')} value={formatHours(summary.longestSessionMinutes)} />
        </>
      ) : (
        <>
          <StatTile label={t('columns.introductions')} value={formatNumber(summary.introductions)} />
          {hasMaintenance && <StatTile label={t('columns.maintenances')} value={formatNumber(summary.maintenances)} />}
        </>
      )}
    </div>
  );
}
