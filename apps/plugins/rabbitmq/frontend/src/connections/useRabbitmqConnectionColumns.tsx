// Columns of the broker connections table, sortable by every data column
// FEATURE: RabbitMQ connections are sorted and searched like every other table
import { DataTableColumn, TableRowActions } from '@attraccess/plugins-frontend-ui';
import { UnplugIcon } from 'lucide-react';
import type { RefObject } from 'react';
import { useRabbitmqTranslations } from '../i18n';
import { MISSING_VALUE, useRabbitmqFormatters } from '../useRabbitmqFormatters';
import {
  RabbitmqConnectionCloseMessage,
  type RabbitmqConnectionCloseMessageHandle,
} from './RabbitmqConnectionCloseMessage';
import type { RabbitmqConnection } from './connections-api';

interface RabbitmqConnectionColumnsOptions {
  mqttServerId: number;
  canManage: boolean;
  closeMessage: RefObject<RabbitmqConnectionCloseMessageHandle | null>;
  onClose: (connection: RabbitmqConnection) => Promise<unknown>;
}

const traffic = (connection: RabbitmqConnection) =>
  connection.recvBytes === null && connection.sendBytes === null
    ? null
    : (connection.recvBytes ?? 0) + (connection.sendBytes ?? 0);

export function useRabbitmqConnectionColumns({
  mqttServerId,
  canManage,
  closeMessage,
  onClose,
}: RabbitmqConnectionColumnsOptions): DataTableColumn<RabbitmqConnection>[] {
  const { t } = useRabbitmqTranslations();
  const format = useRabbitmqFormatters();

  const columns: DataTableColumn<RabbitmqConnection>[] = [
    {
      id: 'client',
      header: t('connections.client'),
      isRowHeader: true,
      sortable: true,
      searchable: true,
      sortValue: (connection) => connection.clientId ?? connection.name,
      cellClassName: 'rmq:font-medium rmq:whitespace-nowrap',
      cell: (connection) => <span title={connection.name}>{connection.clientId ?? connection.name}</span>,
    },
    {
      id: 'user',
      header: t('connections.user'),
      sortable: true,
      searchable: true,
      sortValue: (connection) => connection.user,
      cell: (connection) => connection.user ?? MISSING_VALUE,
    },
    {
      id: 'peer',
      header: t('connections.peer'),
      sortable: true,
      searchable: true,
      sortValue: (connection) => connection.peerHost,
      cellClassName: 'rmq:whitespace-nowrap',
      cell: (connection) =>
        connection.peerHost ? `${connection.peerHost}:${connection.peerPort ?? ''}` : MISSING_VALUE,
    },
    {
      id: 'protocol',
      header: t('connections.protocol'),
      sortable: true,
      sortValue: (connection) => connection.protocol,
      cellClassName: 'rmq:whitespace-nowrap',
      cell: (connection) => connection.protocol ?? MISSING_VALUE,
    },
    {
      id: 'state',
      header: t('common.state'),
      sortable: true,
      sortValue: (connection) => connection.state,
      cell: (connection) => connection.state ?? MISSING_VALUE,
    },
    {
      id: 'connectedAt',
      header: t('connections.connectedSince'),
      sortable: true,
      sortValue: (connection) => connection.connectedAt,
      cellClassName: 'rmq:whitespace-nowrap',
      cell: (connection) => format.dateTime(connection.connectedAt),
    },
    {
      id: 'channels',
      header: t('connections.channels'),
      sortable: true,
      sortValue: (connection) => connection.channels,
      cell: (connection) => format.number(connection.channels),
    },
    {
      id: 'traffic',
      header: t('connections.traffic'),
      sortable: true,
      sortValue: traffic,
      cellClassName: 'rmq:whitespace-nowrap rmq:text-xs',
      cell: (connection) => (
        <>
          <span aria-hidden>↓ </span>
          <span className="rmq:sr-only">{t('connections.received')}: </span>
          {format.bytes(connection.recvBytes)} ({format.rate(connection.recvRate, 'B/s')})
          <br />
          <span aria-hidden>↑ </span>
          <span className="rmq:sr-only">{t('connections.sent')}: </span>
          {format.bytes(connection.sendBytes)} ({format.rate(connection.sendRate, 'B/s')})
        </>
      ),
    },
  ];
  if (!canManage) return columns;
  return [
    ...columns,
    {
      id: 'actions',
      header: null,
      isActions: true,
      cell: (connection) => (
        <TableRowActions
          itemName={connection.clientId ?? connection.name}
          actions={[
            {
              key: 'close',
              label: t('connections.closeTitle'),
              icon: UnplugIcon,
              tone: 'danger',
              onPress: () => onClose(connection),
              'data-cy': `rabbitmq-connection-close-button-${connection.name}`,
              confirm: {
                title: t('connections.closeTitle'),
                message: (
                  <RabbitmqConnectionCloseMessage name={connection.clientId ?? connection.name} ref={closeMessage} />
                ),
                confirmLabel: t('connections.closeConfirm'),
                cancelLabel: t('common.cancel'),
                'data-cy': `rabbitmq-connection-close-modal-${mqttServerId}`,
                confirmDataCy: 'rabbitmq-connection-close-confirm-button',
              },
            },
          ]}
        />
      ),
    },
  ];
}
