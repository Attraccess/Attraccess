// Connections viewer for the MQTT server detail slot (ATT-523): the broker's
// live client connections, with force-close for the manage tier.
import { Button, DataTable, StatusAlert, TableDataLoadingIndicator } from '@attraccess/plugins-frontend-ui';
import { Card, Chip } from '@heroui/react';
import { PlugZapIcon, RefreshCwIcon } from 'lucide-react';
import { useRef } from 'react';
import { useRabbitmqFormatters } from '../useRabbitmqFormatters';
import { useRabbitmqTranslations } from '../i18n';
import { usePolledResource } from '../usePolledResource';
import type { RabbitmqConnectionCloseMessageHandle } from './RabbitmqConnectionCloseMessage';
import { closeConnection, fetchConnections, type RabbitmqConnection } from './connections-api';
import { useRabbitmqConnectionColumns } from './useRabbitmqConnectionColumns';

export const CONNECTIONS_POLL_INTERVAL_MS = 10_000;

export function RabbitmqConnectionsPanel({ mqttServerId, canManage }: { mqttServerId: number; canManage: boolean }) {
  const { t } = useRabbitmqTranslations();
  const format = useRabbitmqFormatters();
  const { data, error, loading, reload } = usePolledResource(
    () => fetchConnections(mqttServerId),
    CONNECTIONS_POLL_INTERVAL_MS,
    t('connections.loadError'),
  );
  const closeMessage = useRef<RabbitmqConnectionCloseMessageHandle>(null);

  const confirmClose = async (connection: RabbitmqConnection) => {
    const message = closeMessage.current;
    message?.showError(null);
    try {
      await closeConnection(mqttServerId, connection.name, message?.reason ?? '');
      void reload();
    } catch (err) {
      message?.showError(err instanceof Error && err.message ? err.message : t('connections.closeError'));
      // The client may be gone already (or the broker changed): show the current list behind the dialog.
      void reload();
      throw err;
    }
  };
  const columns = useRabbitmqConnectionColumns({ mqttServerId, canManage, closeMessage, onClose: confirmClose });

  return (
    <Card
      data-cy={`rabbitmq-connections-panel-${mqttServerId}`}
      className="rmq:w-full rmq:border rmq:border-default-200 rmq:dark:border-default-100"
    >
      <Card.Header className="rmq:flex rmq:flex-row rmq:items-center rmq:justify-between rmq:gap-2">
        <div className="rmq:flex rmq:items-center rmq:gap-2">
          <PlugZapIcon className="rmq:w-5 rmq:h-5 rmq:text-accent-soft-foreground" />
          <h3 className="rmq:text-base rmq:font-semibold rmq:text-default-700">{t('connections.title')}</h3>
          {data && (
            <Chip size="sm" variant="soft">
              {format.number(data.total)}
            </Chip>
          )}
        </div>
        <Button
          isIconOnly
          size="sm"
          variant="ghost"
          aria-label={t('connections.reload')}
          onPress={() => void reload()}
          isPending={loading}
          data-cy={`rabbitmq-connections-reload-${mqttServerId}`}
        >
          <RefreshCwIcon className="rmq:w-4 rmq:h-4" />
        </Button>
      </Card.Header>
      <Card.Content className="rmq:flex rmq:flex-col rmq:gap-3">
        {error && (
          <StatusAlert status="danger" title={t('connections.loadError')} data-cy="rabbitmq-connections-error-alert">
            {error === t('connections.loadError') ? undefined : error}
          </StatusAlert>
        )}
        {!data && !error && <TableDataLoadingIndicator />}
        {data && data.truncated && (
          <StatusAlert status="warning">
            {t('connections.truncated', {
              shown: format.number(data.connections.length),
              total: format.number(data.total),
            })}
          </StatusAlert>
        )}
        {data && (
          // Polling replaces the rows; the sort and search stay as the user set them.
          <DataTable<RabbitmqConnection>
            aria-label={t('connections.title')}
            data-cy="rabbitmq-connections-table"
            columns={columns}
            rows={data.connections}
            getRowId={(connection) => connection.name}
            urlPrefix="rmqConnections"
            defaultSort={{ column: 'client', direction: 'ascending' }}
            search
            emptyMessage={t('connections.empty')}
          />
        )}
      </Card.Content>
    </Card>
  );
}
