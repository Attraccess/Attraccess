// Columns of the Batteries tab: device, charge, level, type, replacement, last replaced and health. Whatever the device
// does not report reads "unknown".
import { DateTimeDisplay, type DataTableColumn } from '@attraccess/plugins-frontend-ui';
import { Link } from '@heroui/react';
import { useNavigate } from 'react-router-dom';
import { chargeSortKey } from '../../../shared/profiles';
import { useMatterTranslations } from '../i18n';
import { matterDevicePath } from '../matterPaths';
import type { BatteryOverviewRow, HealthState } from './api';
import { BatteryChip } from './BatteryChip';
import { HealthChip } from './HealthChip';

const LEVEL_ORDER = { critical: 0, warning: 1, ok: 2 } as const;
/** The worst health first: a device that cannot be reached before one that answers. */
const HEALTH_SEVERITY: Record<HealthState, number> = {
  unreachable: 0,
  faulted: 1,
  stale: 2,
  unknown: 3,
  sleeping: 4,
  reachable: 5,
};

export function useBatteryColumns(): DataTableColumn<BatteryOverviewRow>[] {
  const { t } = useMatterTranslations();
  const navigate = useNavigate();
  const unknown = t('batteries.unknown');
  const yesNo = (value: boolean | null) =>
    value === null ? unknown : t(value ? 'devices.state.yes' : 'devices.state.no');
  return [
    {
      id: 'device',
      header: t('batteries.columns.device'),
      isRowHeader: true,
      sortable: true,
      searchable: true,
      sortValue: (row) => row.name,
      searchValue: (row) => [row.name, row.nodeId, row.batteryType],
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
      // Without a percentage by the charge level; unknown (null) always sorts last.
      sortValue: (row) => chargeSortKey(row),
      cell: (row) => <BatteryChip battery={row} />,
    },
    {
      id: 'level',
      header: t('batteries.columns.level'),
      sortable: true,
      sortValue: (row) => (row.chargeLevel === null ? null : LEVEL_ORDER[row.chargeLevel]),
      className: 'mt:hidden mt:sm:table-cell',
      cell: (row) => (row.chargeLevel ? t(`profiles.enum.${row.chargeLevel}`) : unknown),
    },
    {
      id: 'type',
      header: t('batteries.columns.type'),
      sortable: true,
      sortValue: (row) => row.batteryType,
      className: 'mt:hidden mt:lg:table-cell',
      cell: (row) => <span data-cy="matter-battery-type">{row.batteryType ?? unknown}</span>,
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
          {row.chargingFault && (
            <span className="mt:block mt:text-xs mt:text-warning">{t('batteries.chargingFault')}</span>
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
      cell: (row) => (row.lastReplaced ? <DateTimeDisplay date={row.lastReplaced} /> : unknown),
    },
    {
      id: 'health',
      header: t('batteries.columns.health'),
      sortable: true,
      sortValue: (row) => HEALTH_SEVERITY[row.health],
      className: 'mt:hidden mt:md:table-cell',
      cell: (row) => <HealthChip state={row.health} size="sm" />,
    },
  ];
}
