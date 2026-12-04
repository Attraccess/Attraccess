// Columns of the broker's cluster node table, sortable by every figure
// FEATURE: RabbitMQ stats tables sort like every other table
import { DataTableColumn } from '@attraccess/plugins-frontend-ui';
import { Chip } from '@heroui/react';
import { TriangleAlertIcon } from 'lucide-react';
import type { ReactNode } from 'react';
import { Duration } from '../Duration';
import { useRabbitmqTranslations } from '../i18n';
import { MISSING_VALUE, useRabbitmqFormatters } from '../useRabbitmqFormatters';
import type { RabbitmqNode } from './stats-api';

function Alarm({ alarm, children }: { alarm: boolean | null; children: ReactNode }) {
  const { t } = useRabbitmqTranslations();
  return (
    <span className="rmq:flex rmq:items-center rmq:gap-1 rmq:whitespace-nowrap">
      {children}
      {alarm === true && (
        <Chip size="sm" color="danger" variant="soft">
          <TriangleAlertIcon className="rmq:w-3 rmq:h-3" aria-hidden />
          {t('stats.alarm')}
        </Chip>
      )}
    </span>
  );
}

export function useRabbitmqNodeColumns(): DataTableColumn<RabbitmqNode>[] {
  const { t } = useRabbitmqTranslations();
  const format = useRabbitmqFormatters();
  const ratio = (used: number | null, total: number | null) =>
    used === null ? MISSING_VALUE : `${format.number(used)} / ${format.number(total)}`;

  return [
    {
      id: 'name',
      header: t('stats.nodeName'),
      isRowHeader: true,
      sortable: true,
      sortValue: (node) => node.name,
      cellClassName: 'rmq:font-medium',
      cell: (node) => node.name,
    },
    {
      id: 'running',
      header: t('stats.running'),
      sortable: true,
      sortValue: (node) => node.running,
      cell: (node) => (node.running === null ? MISSING_VALUE : node.running ? t('common.yes') : t('common.no')),
    },
    {
      id: 'memory',
      header: t('stats.memory'),
      sortable: true,
      sortValue: (node) => node.memUsed,
      cell: (node) => (
        <Alarm alarm={node.memAlarm}>
          {format.bytes(node.memUsed)} / {format.bytes(node.memLimit)}
        </Alarm>
      ),
    },
    {
      id: 'disk',
      header: t('stats.disk'),
      sortable: true,
      sortValue: (node) => node.diskFree,
      cell: (node) => (
        <Alarm alarm={node.diskFreeAlarm}>
          {format.bytes(node.diskFree)} / {format.bytes(node.diskFreeLimit)}
        </Alarm>
      ),
    },
    {
      id: 'fileDescriptors',
      header: t('stats.fileDescriptors'),
      sortable: true,
      sortValue: (node) => node.fdUsed,
      cell: (node) => ratio(node.fdUsed, node.fdTotal),
    },
    {
      id: 'sockets',
      header: t('stats.sockets'),
      sortable: true,
      sortValue: (node) => node.socketsUsed,
      cell: (node) => ratio(node.socketsUsed, node.socketsTotal),
    },
    {
      id: 'uptime',
      header: t('stats.uptime'),
      sortable: true,
      sortValue: (node) => node.uptime,
      cellClassName: 'rmq:whitespace-nowrap',
      cell: (node) => <Duration ms={node.uptime} />,
    },
  ];
}
