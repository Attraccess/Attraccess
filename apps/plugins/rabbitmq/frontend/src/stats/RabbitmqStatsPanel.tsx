// Broker stats for the MQTT server detail slot (ATT-524): overview totals, the
// cluster nodes and the queues. Every figure may be missing on older brokers.
import { Button, DataTable, StatusAlert, TableDataLoadingIndicator } from '@attraccess/plugins-frontend-ui';
import { Card } from '@heroui/react';
import { BarChart3Icon, RefreshCwIcon } from 'lucide-react';
import type { ReactNode } from 'react';
import { MISSING_VALUE, useRabbitmqFormatters } from '../useRabbitmqFormatters';
import { useRabbitmqTranslations } from '../i18n';
import { usePolledResource } from '../usePolledResource';
import { fetchStats, type RabbitmqNode, type RabbitmqQueue } from './stats-api';
import { useRabbitmqNodeColumns } from './useRabbitmqNodeColumns';
import { useRabbitmqQueueColumns } from './useRabbitmqQueueColumns';

export const STATS_POLL_INTERVAL_MS = 15_000;

function Stat({ label, value }: { label: string; value: ReactNode }) {
  return (
    <div className="rmq:flex rmq:min-w-0 rmq:flex-col rmq:rounded-lg rmq:border rmq:border-default-200 rmq:dark:border-default-100 rmq:p-3">
      <span className="rmq:text-xs rmq:text-default-500">{label}</span>
      <span className="rmq:text-lg rmq:font-semibold rmq:break-words rmq:text-default-700">{value}</span>
    </div>
  );
}

export function RabbitmqStatsPanel({ mqttServerId }: { mqttServerId: number }) {
  const { t } = useRabbitmqTranslations();
  const format = useRabbitmqFormatters();
  const nodeColumns = useRabbitmqNodeColumns();
  const queueColumns = useRabbitmqQueueColumns();
  const { data, error, loading, reload } = usePolledResource(
    () => fetchStats(mqttServerId),
    STATS_POLL_INTERVAL_MS,
    t('stats.loadError'),
  );
  const overview = data?.overview;

  return (
    <Card
      data-cy={`rabbitmq-stats-panel-${mqttServerId}`}
      className="rmq:w-full rmq:border rmq:border-default-200 rmq:dark:border-default-100"
    >
      <Card.Header className="rmq:flex rmq:flex-row rmq:items-center rmq:justify-between rmq:gap-2">
        <div className="rmq:flex rmq:items-center rmq:gap-2">
          <BarChart3Icon className="rmq:w-5 rmq:h-5 rmq:text-accent-soft-foreground" />
          <h3 className="rmq:text-base rmq:font-semibold rmq:text-default-700">{t('stats.title')}</h3>
        </div>
        <Button
          isIconOnly
          size="sm"
          variant="ghost"
          aria-label={t('stats.reload')}
          onPress={() => void reload()}
          isPending={loading}
          data-cy={`rabbitmq-stats-reload-${mqttServerId}`}
        >
          <RefreshCwIcon className="rmq:w-4 rmq:h-4" />
        </Button>
      </Card.Header>
      <Card.Content className="rmq:flex rmq:flex-col rmq:gap-4">
        {error && (
          <StatusAlert status="danger" title={t('stats.loadError')} data-cy="rabbitmq-stats-error-alert">
            {error === t('stats.loadError') ? undefined : error}
          </StatusAlert>
        )}
        {!data && !error && <TableDataLoadingIndicator />}
        {overview && (
          <>
            <div className="rmq:grid rmq:grid-cols-2 rmq:md:grid-cols-4 rmq:gap-3" data-cy="rabbitmq-stats-overview">
              <Stat label={t('stats.version')} value={overview.rabbitmqVersion ?? MISSING_VALUE} />
              <Stat label={t('stats.erlang')} value={overview.erlangVersion ?? MISSING_VALUE} />
              <Stat label={t('stats.cluster')} value={overview.clusterName ?? MISSING_VALUE} />
              <Stat label={t('stats.connections')} value={format.number(overview.connections)} />
              <Stat label={t('stats.channels')} value={format.number(overview.channels)} />
              <Stat label={t('stats.queues')} value={format.number(overview.queues)} />
              <Stat label={t('stats.consumers')} value={format.number(overview.consumers)} />
              <Stat label={t('stats.ready')} value={format.number(overview.messagesReady)} />
              <Stat label={t('stats.unacked')} value={format.number(overview.messagesUnacknowledged)} />
              <Stat label={t('stats.publishRate')} value={format.rate(overview.publishRate, '/s')} />
              <Stat label={t('stats.deliverRate')} value={format.rate(overview.deliverRate, '/s')} />
            </div>

            <h4 className="rmq:text-sm rmq:font-semibold rmq:text-default-700">{t('stats.nodes')}</h4>
            <DataTable<RabbitmqNode>
              aria-label={t('stats.nodes')}
              data-cy="rabbitmq-stats-nodes-table"
              columns={nodeColumns}
              rows={data.nodes}
              getRowId={(node) => node.name}
              urlPrefix="rmqNodes"
              defaultSort={{ column: 'name', direction: 'ascending' }}
              emptyMessage={t('stats.noNodes')}
            />

            <h4 className="rmq:text-sm rmq:font-semibold rmq:text-default-700">{t('stats.queueList')}</h4>
            {/* The broker lists queues by vhost, then name: no single column matches that default. */}
            <DataTable<RabbitmqQueue>
              aria-label={t('stats.queueList')}
              data-cy="rabbitmq-stats-queues-table"
              columns={queueColumns}
              rows={data.queues}
              getRowId={(queue) => JSON.stringify([queue.vhost, queue.name])}
              urlPrefix="rmqQueues"
              search
              emptyMessage={t('stats.noQueues')}
            />
            {data.totalQueues > data.queues.length && (
              <StatusAlert status="warning">
                {t('stats.queuesTruncated', {
                  shown: format.number(data.queues.length),
                  total: format.number(data.totalQueues),
                })}
              </StatusAlert>
            )}
          </>
        )}
      </Card.Content>
    </Card>
  );
}
