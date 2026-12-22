import { Card, Spinner } from '@heroui/react';
import {
  DataTable,
  DataTableColumn,
  useTranslations,
  useDataTableQuery,
  StatusAlert,
} from '@attraccess/plugins-frontend-ui';
import { CompanionDevice, useListCompanionDevices, useGetCompanionVersions } from '@attraccess/react-query-client';
import { DeviceRow } from './DeviceRow';
import en from './en.json';
import de from './de.json';

interface CompanionDevicesCardProps {
  onRenameStart: (device: CompanionDevice) => void;
}

export function CompanionDevicesCard({ onRenameStart }: CompanionDevicesCardProps) {
  const { t } = useTranslations({ en, de });
  const devicesQuery = useListCompanionDevices({}, undefined, {
    refetchInterval: 30000,
  });
  const { data: devices } = devicesQuery;
  const { isLoading, error } = useDataTableQuery(devicesQuery);
  const { data: manifest } = useGetCompanionVersions();
  // DeviceRow renders the cells (it loads each device's live status); the columns define headers, sort and search.
  const columns: DataTableColumn<CompanionDevice>[] = [
    {
      id: 'name',
      header: t('devices.columns.name'),
      isRowHeader: true,
      sortable: true,
      searchable: true,
      sortValue: (device) => device.name,
    },
    { id: 'status', header: t('devices.columns.status') },
    {
      id: 'lastSeen',
      header: t('devices.columns.lastSeen'),
      sortable: true,
      sortValue: (device) => new Date(device.lastConnection),
    },
    {
      id: 'version',
      header: t('devices.columns.version'),
      sortable: true,
      searchable: true,
      sortValue: (device) => device.appVersion,
    },
    { id: 'actions', header: null, isActions: true },
  ];

  return (
    <Card>
      <Card.Header className="flex flex-col items-start gap-1">
        <span className="text-base font-semibold">{t('devices.title')}</span>
        <span className="text-sm text-default-500">{t('devices.subtitle')}</span>
      </Card.Header>
      <Card.Content className="flex flex-col gap-4">
        {devicesQuery.isError && devices && <StatusAlert status="warning" role="status" title={t('refreshError')} />}
        {isLoading ? (
          <div className="flex justify-center py-6">
            <Spinner size="sm" />
          </div>
        ) : (
          <DataTable
            aria-label={t('devices.title')}
            columns={columns}
            rows={devices}
            error={error}
            search
            urlPrefix="devices"
            dependencies={[manifest?.version, onRenameStart]}
            renderRow={(device) => (
              <DeviceRow
                key={device.id}
                device={device}
                latestVersion={manifest?.version ?? null}
                onRenameStart={onRenameStart}
              />
            )}
          />
        )}
      </Card.Content>
    </Card>
  );
}
