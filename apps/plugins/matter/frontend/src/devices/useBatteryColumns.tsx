// Columns of the Batteries tab: device, charge, level, replacement, last replaced and health.
import { DateTimeDisplay, type DataTableColumn } from '@attraccess/plugins-frontend-ui';
import { Link } from '@heroui/react';
import { useNavigate } from 'react-router-dom';
import { useMatterTranslations } from '../i18n';
import { matterDevicePath } from '../matterPaths';
import type { BatteryOverviewRow } from './api';
import { BatteryChip } from './BatteryChip';
import { HealthChip } from './HealthChip';

const LEVEL_ORDER = { critical: 0, warning: 1, ok: 2 } as const;

export function useBatteryColumns(): DataTableColumn<BatteryOverviewRow>[] {
  const { t } = useMatterTranslations();
  const navigate = useNavigate();
  const yesNo = (value: boolean | null) => (value === null ? '–' : t(value ? 'devices.state.yes' : 'devices.state.no'));
  return [
    {
      id: 'device',
      header: t('batteries.columns.device'),
      isRowHeader: true,
      sortable: true,
      searchable: true,
      sortValue: (row) => row.name,
      searchValue: (row) => [row.name, row.nodeId, row.replacementDescription],
      cell: (row) => (
        <Link
          className="mt:cursor-pointer"
          onPress={() => navigate(matterDevicePath(row.nodeId))}
          data-cy="matter-battery-device"
        >
          {row.name}
        </Link>
      ),
    },
    {
      id: 'charge',
      header: t('batteries.columns.charge'),
      sortable: true,
      // Unknown charge (null) always sorts last.
      sortValue: (row) => row.percent,
      cell: (row) => <BatteryChip battery={row} />,
    },
    {
      id: 'level',
      header: t('batteries.columns.level'),
      sortable: true,
      sortValue: (row) => (row.chargeLevel === null ? null : LEVEL_ORDER[row.chargeLevel]),
      className: 'mt:hidden mt:sm:table-cell',
      cell: (row) => (row.chargeLevel ? t(`profiles.enum.${row.chargeLevel}`) : '–'),
    },
    {
      id: 'replacement',
      header: t('batteries.columns.replacement'),
      sortable: true,
      sortValue: (row) => row.replacementNeeded,
      className: 'mt:hidden mt:md:table-cell',
      cell: (row) => (
        <span>
          {yesNo(row.replacementNeeded)}
          {row.replacementDescription && (
            <span className="mt:block mt:text-xs mt:text-muted">{row.replacementDescription}</span>
          )}
          {row.chargingFault && (
            <span className="mt:block mt:text-xs mt:text-danger">{t('batteries.chargingFault')}</span>
          )}
        </span>
      ),
    },
    {
      id: 'lastReplaced',
      header: t('batteries.columns.lastReplaced'),
      sortable: true,
      sortValue: (row) => (row.lastReplaced ? new Date(row.lastReplaced) : null),
      className: 'mt:hidden mt:lg:table-cell',
      cell: (row) => (row.lastReplaced ? <DateTimeDisplay date={row.lastReplaced} /> : t('batteries.neverSeen')),
    },
    {
      id: 'health',
      header: t('batteries.columns.health'),
      sortable: true,
      sortValue: (row) => row.health,
      className: 'mt:hidden mt:md:table-cell',
      cell: (row) => <HealthChip state={row.health} size="sm" />,
    },
  ];
}
