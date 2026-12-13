import { useDevicesGetAll } from '@attraccess/react-query-client';
import { DataTable, PageHeader, StatusAlert } from '@attraccess/plugins-frontend-ui';
import { PlusIcon, SearchIcon } from 'lucide-react';
import { useNavigate } from 'react-router-dom';
import { FIND_DEVICES_PATH, NEW_DEVICE_PATH } from '../shared/devicePaths';
import { refreshInterval } from '../shared/refreshInterval';
import { ProviderProblems } from './ProviderProblems';
import { useDeviceColumns } from './useDeviceColumns';
import { useDeviceFilters } from './useDeviceFilters';
import { useListTranslations } from './useListTranslations';

/** Every device of core and the plugins, with what it reports now and which flows use it. */
export function DevicesPage() {
  const { t } = useListTranslations();
  const navigate = useNavigate();
  const { data, isLoading, error, refetch, isFetching } = useDevicesGetAll({}, undefined, {
    refetchInterval: refreshInterval,
  });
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
            key: 'find',
            label: t('find'),
            icon: <SearchIcon className="size-4" />,
            variant: 'secondary',
            onPress: () => navigate(FIND_DEVICES_PATH),
            dataCy: 'devices-find',
          },
          {
            key: 'create',
            label: t('create'),
            icon: <PlusIcon className="size-4" />,
            variant: 'primary',
            onPress: () => navigate(NEW_DEVICE_PATH),
            dataCy: 'devices-create',
          },
        ]}
      />
      {error && data && (
        <div className="mb-4">
          <StatusAlert status="warning" title={t('refreshError')} data-cy="devices-not-current" />
        </div>
      )}
      <ProviderProblems providers={data?.providers ?? []} />
      <DataTable
        aria-label={t('title')}
        columns={columns}
        rows={devices}
        getRowId={({ provider, id }) => `${provider}/${id}`}
        search={{ placeholder: t('search') }}
        filters={filters}
        defaultSort={{ column: 'name', direction: 'ascending' }}
        isLoading={isLoading}
        error={
          error && !data ? { title: t('loadError'), onRetry: () => void refetch(), isRetrying: isFetching } : undefined
        }
        emptyMessage={t('empty')}
        data-cy="devices-table"
      />
    </div>
  );
}
