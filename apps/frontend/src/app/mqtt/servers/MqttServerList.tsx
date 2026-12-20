import {
  AlertStatusIcon,
  DataTable,
  DataTableColumn,
  TableRowActions,
  useTranslations,
} from '@attraccess/plugins-frontend-ui';
import { Alert, AlertContent, AlertDescription, Spinner } from '@heroui/react';
import { PencilIcon, Trash2Icon } from 'lucide-react';
import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useToastMessage } from '../../../components/toastProvider';
import en from './translations/list/en.json';
import de from './translations/list/de.json';
import {
  MqttServer,
  type MqttServerConnectionStatus,
  useMqttServersGetAll,
  useMqttServersDeleteOne,
  useMqttServersGetAllKey,
} from '@attraccess/react-query-client';
import { useQueryClient } from '@tanstack/react-query';
import { PluginSlot } from '../../plugins/PluginSlot';
import { MQTT_SERVER_LIST_ROW_SLOT, MqttServerSlotContext } from '../mqtt.slots';
import { MqttServerStatusChip, STATUS_SEVERITY, useStatusDetail } from './status/MqttServerStatusChip';
import { useMqttServerStatuses } from './status/useMqttServerStatuses';
import { devicesUsingServer, type ServerInUse } from './serverInUse';
import { ServerInUseDialog } from './ServerInUseDialog';

export function MqttServerList() {
  const { t } = useTranslations({ en, de });
  const navigate = useNavigate();
  const { success, error: showError } = useToastMessage();
  const queryClient = useQueryClient();
  const [refusal, setRefusal] = useState<ServerInUse | null>(null);
  const statuses = useMqttServerStatuses();

  const { data: servers = [], isLoading, error } = useMqttServersGetAll();

  const deleteServer = useMqttServersDeleteOne(undefined, {
    onSuccess: () => {
      success({
        title: t('serverDeleted'),
        description: t('serverDeletedDesc'),
      });
      queryClient.invalidateQueries({
        queryKey: [useMqttServersGetAllKey],
      });
    },
    onError: (err) => {
      if (devicesUsingServer(err)) return;
      showError({
        title: t('errorGeneric'),
        description: err instanceof Error ? err.message : t('failedToDelete'),
      });
    },
  });

  const handleEditServer = (serverId: number) => {
    navigate(`/devices/mqtt/servers/${serverId}`);
  };

  // Resolves when devices still use the server: the dialog that asked then makes room for the one that lists them.
  const handleDeleteServer = async ({ id, name }: MqttServer) => {
    try {
      await deleteServer.mutateAsync({ path: { id } });
    } catch (err) {
      const devices = devicesUsingServer(err);
      if (!devices) throw err;
      setRefusal({ serverName: name, devices });
    }
  };

  if (isLoading) {
    return (
      <div className="flex items-center justify-center p-4">
        <Spinner color="accent" data-cy="mqtt-server-list-loading-spinner" />
      </div>
    );
  }

  if (error) {
    return (
      <Alert status="danger" data-cy="mqtt-server-list-error-alert">
        <AlertStatusIcon status="danger" />
        <AlertContent>
          <AlertDescription>{t('errorLoading')}</AlertDescription>
        </AlertContent>
      </Alert>
    );
  }

  const columns: DataTableColumn<MqttServer>[] = [
    {
      id: 'name',
      header: t('columnName'),
      isRowHeader: true,
      sortable: true,
      searchable: true,
      sortValue: (server) => server.name,
      cell: (server) => (
        <div className="flex flex-row items-center gap-2">
          {server.name}
          <PluginSlot<MqttServerSlotContext> slotId={MQTT_SERVER_LIST_ROW_SLOT} context={{ mqttServerId: server.id }} />
        </div>
      ),
    },
    {
      id: 'address',
      header: t('columnAddress'),
      sortable: true,
      searchable: true,
      sortValue: (server) => `${server.host}:${server.port}`,
      cellClassName: 'whitespace-nowrap',
      cell: (server) => `${server.host}:${server.port}`,
    },
    {
      id: 'status',
      header: t('columnStatus'),
      sortable: true,
      sortValue: (server) => {
        const status = statuses[String(server.id)];
        return status ? STATUS_SEVERITY[status.state] : STATUS_SEVERITY.not_in_use + 1;
      },
      cell: (server) => <StatusCell status={statuses[String(server.id)]} serverId={server.id} />,
    },
    {
      id: 'actions',
      header: null,
      isActions: true,
      cell: (server) => (
        <TableRowActions
          itemName={server.name}
          actions={[
            {
              key: 'edit',
              label: t('editServer'),
              icon: PencilIcon,
              onPress: () => handleEditServer(server.id),
              'data-cy': `mqtt-server-list-item-edit-button-${server.id}`,
            },
            {
              key: 'delete',
              label: t('deleteServer'),
              icon: Trash2Icon,
              tone: 'danger',
              onPress: () => handleDeleteServer(server),
              confirm: {
                title: t('deleteConfirmTitle', { name: server.name }),
                message: t('deleteConfirmation', { name: server.name }),
                cancelLabel: t('cancel'),
                'data-cy': 'mqtt-server-list-delete-confirmation-modal',
                confirmDataCy: 'mqtt-server-list-delete-confirmation-delete-button',
                cancelDataCy: 'mqtt-server-list-delete-confirmation-cancel-button',
              },
              'data-cy': `mqtt-server-list-item-delete-button-${server.id}`,
            },
          ]}
        />
      ),
    },
  ];

  return (
    <>
      <DataTable
        aria-label={t('tableLabel')}
        columns={columns}
        rows={servers}
        getRowHref={(server) => `/devices/mqtt/servers/${server.id}`}
        search
        urlPrefix="servers"
        emptyMessage={t('noServersConfigured')}
        data-cy="mqtt-server-list-table"
      />
      <ServerInUseDialog refusal={refusal} onClose={() => setRefusal(null)} />
    </>
  );
}

function StatusCell({
  status,
  serverId,
}: Readonly<{ status: MqttServerConnectionStatus | undefined; serverId: number }>) {
  const detail = useStatusDetail(status);
  if (!status) return null;
  return (
    <div className="flex flex-col items-start gap-1">
      <MqttServerStatusChip status={status} data-cy={`mqtt-server-list-status-${serverId}`} />
      {detail && <span className="text-xs text-muted break-words max-w-xs">{detail}</span>}
    </div>
  );
}
