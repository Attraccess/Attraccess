// Columns of the WAGO controllers table; the rows themselves render their cells (ControllerRow, CommissioningRow)
// FEATURE: WAGO controllers are sorted and searched like every other table
import type { DataTableColumn } from '@attraccess/plugins-frontend-ui';
import { useWagoTranslations } from '../i18n';
import type { TableRowData } from './controllersTableModel';

function rowName(row: TableRowData) {
  return row.kind === 'controller'
    ? (row.controller.name ?? row.controller.hardwareId)
    : (row.session.controllerName ?? row.session.hardwareId);
}

function rowStatus(row: TableRowData) {
  return row.kind === 'controller' ? row.controller.trustState : row.session.state;
}

function rowLastSeen(row: TableRowData) {
  const value = row.kind === 'controller' ? row.controller.lastHeartbeatAt : row.session.updatedAt;
  return value ? new Date(value) : null;
}

export function useControllerColumns(): DataTableColumn<TableRowData>[] {
  const { t } = useWagoTranslations();
  return [
    { id: 'name', header: t('controllers.controller'), isRowHeader: true, sortable: true, sortValue: rowName },
    { id: 'status', header: t('controllers.status'), sortable: true, sortValue: rowStatus },
    { id: 'runtime', header: t('controllers.runtime') },
    {
      id: 'heartbeat',
      header: t('controllers.heartbeat'),
      className: 'wg:hidden wg:lg:table-cell',
      sortable: true,
      sortValue: rowLastSeen,
    },
    { id: 'mainAction', header: t('controllers.mainAction'), isHeaderHidden: true },
    { id: 'actions', header: null, isActions: true },
  ];
}
