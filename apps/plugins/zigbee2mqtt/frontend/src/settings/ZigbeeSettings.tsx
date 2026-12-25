// `admin.settings` slot: the connections to Zigbee2MQTT and the plugin's settings. The devices have their own pages.
import {
  Button,
  DataTable,
  EmptyState,
  StandardModal,
  TableActionsColumnHeader,
  TableDataLoadingIndicator,
  TableRowActions,
  type DataTableColumn,
} from '@attraccess/plugins-frontend-ui';
import { ModalBody, ModalHeader, ModalHeading } from '@heroui/react';
import { useMutation } from '@tanstack/react-query';
import { PencilIcon, UnplugIcon } from 'lucide-react';
import { useState } from 'react';
import { ConnectStep } from '../add/ConnectStep';
import { deleteBridge, type Bridge } from '../api';
import { useZigbeeTranslations } from '../i18n';
import { ErrorAlert } from '../shared/ErrorAlert';
import { useBridges } from '../shared/useBridges';
import { useMqttServers } from '../shared/useMqttServers';
import { AffectedFlows } from './AffectedFlows';
import { BridgeForm } from './BridgeForm';
import { BridgeStatusChip } from './BridgeStatusChip';
import { PictureSetting } from './PictureSetting';

export function ZigbeeSettings() {
  const { t, language } = useZigbeeTranslations();
  const { bridges, error, reload } = useBridges();
  const servers = useMqttServers();
  /** `add`, or the connection being edited. */
  const [form, setForm] = useState<Bridge | 'add' | null>(null);
  const remove = useMutation({ mutationFn: deleteBridge, onSuccess: reload });
  const serverName = (id: number) => servers.data?.find((server) => server.id === id)?.name ?? `#${id}`;
  const close = () => setForm(null);
  const saved = () => {
    close();
    void reload();
  };

  const columns: DataTableColumn<Bridge>[] = [
    {
      id: 'name',
      header: t('connections.name'),
      isRowHeader: true,
      sortable: true,
      sortValue: (bridge) => bridge.name ?? bridge.baseTopic,
      cell: (bridge) => (
        // Capped, so only a word wider than that is broken and never an ordinary one to make room.
        <span className="zz:flex zz:max-w-48 zz:flex-col zz:wrap-break-word">
          <span>{bridge.name ?? bridge.baseTopic}</span>
          <span className="zz:text-xs zz:text-muted">
            {serverName(bridge.mqttServerId)} · {bridge.baseTopic}
          </span>
        </span>
      ),
    },
    {
      id: 'status',
      header: t('connections.status'),
      sortable: true,
      sortValue: (bridge) => bridge.status,
      cell: (bridge) => <BridgeStatusChip bridge={bridge} />,
    },
    {
      id: 'actions',
      header: <TableActionsColumnHeader />,
      isActions: true,
      cell: (bridge) => (
        <TableRowActions
          itemName={bridge.name ?? bridge.baseTopic}
          data-cy={`zigbee-connection-actions-${bridge.id}`}
          actions={[
            { key: 'edit', label: t('connections.edit'), icon: PencilIcon, onPress: () => setForm(bridge) },
            {
              key: 'disconnect',
              label: t('connections.disconnect'),
              icon: UnplugIcon,
              tone: 'danger',
              onPress: () => remove.mutateAsync(bridge.id),
              confirm: {
                title: t('connections.disconnectTitle', {
                  name: bridge.name || `${serverName(bridge.mqttServerId)} · ${bridge.baseTopic}`,
                }),
                message: (
                  <div className="zz:flex zz:flex-col zz:gap-2">
                    <p>{t('connections.disconnectText')}</p>
                    <AffectedFlows deviceIds={bridge.deviceIds} />
                  </div>
                ),
              },
            },
          ]}
        />
      ),
    },
  ];

  return (
    <div className="zz:flex zz:flex-col zz:gap-4">
      <ErrorAlert error={error ? new Error(`${t('connections.loadError')}: ${error}`) : remove.error} />
      {!bridges && !error && <TableDataLoadingIndicator />}
      {bridges && (
        <DataTable<Bridge>
          aria-label={t('connections.title')}
          data-cy="zigbee-connections"
          columns={columns}
          rows={bridges}
          getRowId={(bridge) => String(bridge.id)}
          urlPrefix="zigbee"
          emptyContent={<EmptyState message={t('connections.empty')} />}
          dependencies={[servers.data, language]}
        />
      )}
      <div>
        <Button variant="secondary" onPress={() => setForm('add')} data-cy="zigbee-add-connection">
          {t(bridges?.length ? 'connections.add' : 'connections.addTitle')}
        </Button>
      </div>
      <PictureSetting />
      <StandardModal isOpen={form !== null} onOpenChange={(open) => !open && close()}>
        <ModalHeader>
          <ModalHeading>{t(form === 'add' ? 'connections.addTitle' : 'connections.editTitle')}</ModalHeading>
        </ModalHeader>
        <ModalBody className="zz:p-1">
          {form === 'add' && <ConnectStep onConnected={saved} onCancel={close} />}
          {form !== null && form !== 'add' && (
            <BridgeForm servers={servers.data ?? []} bridge={form} onSaved={saved} onCancel={close} />
          )}
        </ModalBody>
      </StandardModal>
    </div>
  );
}
