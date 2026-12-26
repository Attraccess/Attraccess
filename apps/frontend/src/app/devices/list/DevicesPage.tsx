import { useDevicesGetAll } from '@attraccess/react-query-client';
import { DataTable, PageHeader, StatusAlert, useDataTableQuery } from '@attraccess/plugins-frontend-ui';
import { PlusIcon } from 'lucide-react';
import { useNavigate } from 'react-router-dom';
import { AddDevicePicker } from '../add/AddDevicePicker';
import { MqttDuplicatesNotice } from '../replace/MqttDuplicatesNotice';
import { DEVICES_PATH, devicePath, NEW_DEVICE_PATH } from '../shared/devicePaths';
import { refreshInterval } from '../shared/refreshInterval';
import { ProviderProblems } from './ProviderProblems';
import { useDeviceColumns } from './useDeviceColumns';
import { useDeviceFilters } from './useDeviceFilters';
import { useListTranslations } from './useListTranslations';

/** Every device of core and the plugins, with what it reports now and which flows use it. */
export function DevicesPage({ isPickerOpen = false }: Readonly<{ isPickerOpen?: boolean }>) {
  const { t } = useListTranslations();
  const navigate = useNavigate();
  const devicesQuery = useDevicesGetAll({}, undefined, { refetchInterval: refreshInterval });
  const { data, error } = devicesQuery;
  // Keeps the error while the retry or the next poll fetches again.
  const loadState = useDataTableQuery(devicesQuery, { errorMessage: { title: t('loadError') } });
  const devices = data?.devices ?? [];
  const columns = useDeviceColumns();
  const filters = useDeviceFilters(devices);

  return (
    <div>
      <PageHeader
        title={t('title')}
        subtitle={t('subtitle')}
        actions={[
          {
            key: 'add',
            label: t('add'),
            icon: <PlusIcon className="size-4" />,
            variant: 'primary',
            onPress: () => navigate(NEW_DEVICE_PATH),
            dataCy: 'devices-add',
          },
        ]}
      />
      {error && data && (
        <div className="mb-4">
          <StatusAlert status="warning" role="alert" title={t('refreshError')} data-cy="devices-not-current" />
        </div>
      )}
      <ProviderProblems providers={data?.providers ?? []} />
      <MqttDuplicatesNotice />
      <DataTable
        aria-label={t('title')}
        columns={columns}
        rows={devices}
        getRowId={({ provider, id }) => `${provider}/${id}`}
        getRowHref={(device) => devicePath(device)}
        search={{ placeholder: t('search') }}
        filters={filters}
        defaultSort={{ column: 'name', direction: 'ascending' }}
        {...loadState}
        emptyMessage={t('empty')}
        data-cy="devices-table"
      />
      <AddDevicePicker isOpen={isPickerOpen} onClose={() => navigate(DEVICES_PATH)} />
    </div>
  );
}
