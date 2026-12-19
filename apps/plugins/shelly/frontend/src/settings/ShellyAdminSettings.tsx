// `admin.settings` slot: the Shelly devices at a glance, with the firmware each runs and the updates waiting. The
// device pages of Attraccess hold everything else.
import {
  Button,
  DataTable,
  EmptyState,
  StatusAlert,
  TableDataLoadingIndicator,
  type DataTableColumn,
} from '@attraccess/plugins-frontend-ui';
import { useNavigate } from 'react-router-dom';
import type { ShellyDevice } from '../api';
import { FirmwareCell } from '../devices/firmware/FirmwareCell';
import { useShellyTranslations } from '../i18n';
import { useFirmwareOverview } from './useFirmwareOverview';

/** The firmware page of a Shelly device, by its hardware id. */
const firmwarePath = (hardwareId: string) => `/devices/shelly/${encodeURIComponent(hardwareId)}/firmware`;

export function ShellyAdminSettings() {
  const { t, language } = useShellyTranslations();
  const navigate = useNavigate();
  const { devices, firmware, loading, error } = useFirmwareOverview();

  const columns: DataTableColumn<ShellyDevice>[] = [
    {
      id: 'name',
      header: t('devices.device'),
      isRowHeader: true,
      sortable: true,
      searchable: true,
      sortValue: (device) => device.name,
      cell: (device) => device.name,
    },
    {
      id: 'firmware',
      header: t('devices.firmware'),
      cell: (device) => <FirmwareCell entry={firmware[device.id]} />,
    },
    {
      id: 'actions',
      header: null,
      isActions: true,
      cell: ({ id, hardwareId }) =>
        hardwareId ? (
          <Button
            size="sm"
            variant="secondary"
            onPress={() => navigate(firmwarePath(hardwareId))}
            data-cy={`shelly-admin-open-${id}`}
          >
            {t('settings.openFirmware')}
          </Button>
        ) : null,
    },
  ];

  if (loading) return <TableDataLoadingIndicator />;
  if (error) {
    return (
      <StatusAlert status="danger" title={t('devices.loadError')}>
        {error}
      </StatusAlert>
    );
  }
  return (
    <div className="sh:flex sh:flex-col sh:gap-3">
      <p className="sh:text-sm sh:text-muted">{t('settings.description')}</p>
      <DataTable<ShellyDevice>
        aria-label={t('devices.table')}
        data-cy="shelly-device-table"
        columns={columns}
        rows={devices}
        getRowHref={(device) => (device.hardwareId ? firmwarePath(device.hardwareId) : undefined)}
        urlPrefix="shelly"
        search
        emptyContent={<EmptyState message={t('devices.empty')} />}
        dependencies={[firmware, language]}
      />
    </div>
  );
}
