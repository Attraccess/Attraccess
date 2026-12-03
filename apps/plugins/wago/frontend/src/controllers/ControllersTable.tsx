import { DataTable } from '@attraccess/plugins-frontend-ui';
import { useState } from 'react';
import type { CommissioningSession } from '../api/client';
import { useWagoTranslations } from '../i18n';
import { CommissioningRow } from './CommissioningRow';
import { ControllerDetailsDrawer } from './ControllerDetailsDrawer';
import { ControllerRow } from './ControllerRow';
import { PAGE_SIZE, type ControllersTableProps, type TableRowData } from './controllersTableModel';
import { useControllerColumns } from './useControllerColumns';

export function ControllersTable({ controllers, sessions, onClaim, onConfigure, onResume }: ControllersTableProps) {
  const { t } = useWagoTranslations();
  const columns = useControllerColumns();
  const [selectedKey, setSelectedKey] = useState<string | null>(null);
  const activeSessions = sessions.filter(
    (session) =>
      session.state !== 'completed' &&
      (session.state !== 'revoked' ||
        !!session.runtimeRecoveryAvailable ||
        !!session.managedAccessAvailable ||
        !!session.dockerProvisionState ||
        !!session.managementControllerId),
  );
  const sessionsByHardware = new Map<string, CommissioningSession>();
  for (const session of sessions) {
    if (!sessionsByHardware.has(session.hardwareId)) sessionsByHardware.set(session.hardwareId, session);
  }
  const controllerHardware = new Set(controllers.map((controller) => controller.hardwareId));
  const rows: TableRowData[] = [
    ...controllers.map((controller) => ({
      key: `controller-${controller.id}`,
      kind: 'controller' as const,
      controller,
      session: sessionsByHardware.get(controller.hardwareId) ?? null,
    })),
    ...activeSessions
      .filter((session) => !controllerHardware.has(session.hardwareId))
      .map((session) => ({ key: `session-${session.id}`, kind: 'session' as const, session })),
  ];
  const selectedRow = rows.find((row) => row.key === selectedKey);

  return (
    <div>
      {/* Only the visible page renders rows, so only its controllers poll their runtime status. */}
      <DataTable<TableRowData>
        aria-label={t('controllers.table')}
        columns={columns}
        rows={rows}
        getRowId={(row) => row.key}
        urlPrefix="controllers"
        search={{
          placeholder: t('controllers.search'),
          fields: (row) => [
            row.kind === 'controller' ? row.controller.name : row.session.controllerName,
            row.kind === 'controller' ? row.controller.hardwareId : row.session.hardwareId,
            row.session?.targetHost,
          ],
        }}
        pageSize={PAGE_SIZE}
        emptyMessage={t('controllers.empty')}
        renderRow={(row) =>
          row.kind === 'session' ? (
            <CommissioningRow row={row} onResume={onResume} onDetails={() => setSelectedKey(row.key)} />
          ) : (
            <ControllerRow
              row={row}
              onClaim={onClaim}
              onConfigure={onConfigure}
              onDetails={() => setSelectedKey(row.key)}
            />
          )
        }
      />
      {selectedRow && (
        <ControllerDetailsDrawer
          key={selectedRow.key}
          row={selectedRow}
          onClose={() => setSelectedKey(null)}
          onConfigure={onConfigure}
          onResume={onResume}
        />
      )}
    </div>
  );
}
