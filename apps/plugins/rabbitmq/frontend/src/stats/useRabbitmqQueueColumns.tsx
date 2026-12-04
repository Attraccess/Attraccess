// Columns of the broker's queue table, sortable and searchable by name, vhost and type
// FEATURE: RabbitMQ stats tables sort like every other table
import { DataTableColumn } from '@attraccess/plugins-frontend-ui';
import { useRabbitmqTranslations } from '../i18n';
import { MISSING_VALUE, useRabbitmqFormatters } from '../useRabbitmqFormatters';
import type { RabbitmqQueue } from './stats-api';

export function useRabbitmqQueueColumns(): DataTableColumn<RabbitmqQueue>[] {
  const { t } = useRabbitmqTranslations();
  const format = useRabbitmqFormatters();

  return [
    {
      id: 'name',
      header: t('stats.queueName'),
      isRowHeader: true,
      sortable: true,
      searchable: true,
      sortValue: (queue) => queue.name,
      cellClassName: 'rmq:font-medium',
      cell: (queue) => queue.name,
    },
    {
      id: 'vhost',
      header: t('stats.vhost'),
      sortable: true,
      searchable: true,
      sortValue: (queue) => queue.vhost,
      cell: (queue) => queue.vhost,
    },
    {
      id: 'type',
      header: t('stats.type'),
      sortable: true,
      searchable: true,
      sortValue: (queue) => queue.type,
      cell: (queue) => queue.type ?? MISSING_VALUE,
    },
    {
      id: 'ready',
      header: t('stats.ready'),
      sortable: true,
      sortValue: (queue) => queue.messagesReady,
      cell: (queue) => format.number(queue.messagesReady),
    },
    {
      id: 'unacked',
      header: t('stats.unacked'),
      sortable: true,
      sortValue: (queue) => queue.messagesUnacknowledged,
      cell: (queue) => format.number(queue.messagesUnacknowledged),
    },
    {
      id: 'consumers',
      header: t('stats.consumers'),
      sortable: true,
      sortValue: (queue) => queue.consumers,
      cell: (queue) => format.number(queue.consumers),
    },
    {
      id: 'state',
      header: t('common.state'),
      sortable: true,
      sortValue: (queue) => queue.state,
      cell: (queue) => queue.state ?? MISSING_VALUE,
    },
  ];
}
