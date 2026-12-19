import { DataTable, StatusAlert, type DataTableRowProps } from '@attraccess/plugins-frontend-ui';
import { useMatterTranslations } from '../i18n';
import { useMatterPermissions } from '../permissions';
import { matterDevicePath } from '../matterPaths';
import { useMatterErrorText } from '../useMatterErrorText';
import type { BatteryOverviewRow } from '../devices/api';
import { useBatteryColumns } from '../devices/useBatteryColumns';
import { useDeviceOverview } from '../devices/useDeviceOverview';

/**
 * Batteries: every battery of the fabric, lowest charge first, searchable and sortable. A charge the device does not
 * report reads "unknown" and sorts last. Visible with `matter.devices.read`; the notification levels are in Settings.
 */
export function BatteriesTab() {
  const { t, language } = useMatterTranslations();
  const errorText = useMatterErrorText();
  const { canRead } = useMatterPermissions();
  const overview = useDeviceOverview(canRead);
  const columns = useBatteryColumns();
  return (
    <div className="mt:flex mt:flex-col mt:gap-4" data-cy="matter-batteries-tab">
      <p className="mt:text-sm mt:text-muted">{t('batteries.intro')}</p>
      {overview.error ? (
        <StatusAlert status="danger" title={t('batteries.loadError')} data-cy="matter-batteries-error">
          {errorText(overview.failure, (code) => `devices.liveError.${code}`)}
        </StatusAlert>
      ) : (
        <DataTable<BatteryOverviewRow>
          aria-label={t('batteries.table')}
          data-cy="matter-batteries-table"
          columns={columns}
          rows={overview.data?.batteries}
          isLoading={overview.loading}
          getRowId={(row) => `${row.nodeId}:${row.endpointId}`}
          getRowHref={(row) => matterDevicePath(row.nodeId)}
          rowProps={(row): DataTableRowProps => ({ 'data-cy': `matter-battery-row-${row.nodeId}-${row.endpointId}` })}
          urlPrefix="batteries"
          search
          defaultSort={{ column: 'charge', direction: 'ascending' }}
          emptyMessage={t('batteries.empty')}
          dependencies={[language]}
        />
      )}
    </div>
  );
}
