import { maintenanceUserName } from '../maintenance-hub/maintenanceUserName';
import { Button, Card, cn } from '@heroui/react';
import {
  MaintenanceReasonDisplay,
  useFormattedMaintenanceReason,
} from '../../../../components/MaintenanceReasonDisplay/index';
import { HTMLAttributes, useMemo } from 'react';
import {
  DataTable,
  DataTableColumn,
  type DataTableFilter,
  DateTimeDisplay,
  EmptyState,
  LabeledSwitch,
  PageAction,
  PageHeader,
  TableRowActions,
  toApiSort,
  useTableUrlState,
  useTranslations,
} from '@attraccess/plugins-frontend-ui';
import { MarkDoneModal } from './mark-done/index';
import { CheckCircleIcon, ConstructionIcon, ExternalLinkIcon, PlusIcon } from 'lucide-react';
import { FlatSection } from '../../../../components/flatSection';
import {
  MaintenanceSortField,
  SortDirection,
  ResourceMaintenance,
  useFindMaintenances,
} from '@attraccess/react-query-client';
import { useNavigate } from 'react-router-dom';
import de from './de.json';
import en from './en.json';
import { ResourceMaintenanceUpsertModal } from './upsert/index';
import { useNow } from '../../../../hooks/useNow';
import { isMaintenanceActive, isMaintenancePast } from '../../../../utils/maintenanceState';
import { MaintenanceEndDisplay } from '../../../../components/MaintenanceEndDisplay';

const PAGE_SIZE = 10;
const PAST_FILTER = 'past';

/** The API's sort fields; the column ids match them. */
const SORTABLE_COLUMNS: readonly `${MaintenanceSortField}`[] = ['startTime', 'endTime', 'completedAt'];

type MaintenanceRow = ResourceMaintenance & { isActive: boolean; isPast: boolean };

export interface Props extends Omit<HTMLAttributes<HTMLElement>, 'children'> {
  resourceId: number;
  variant?: 'card' | 'flat';
}

export function MaintenanceManagement(props: Props) {
  const { resourceId, variant = 'card', className, ...htmlProps } = props;

  const { t } = useTranslations({
    de,
    en,
  });

  const navigate = useNavigate();
  const formatReason = useFormattedMaintenanceReason();

  const filters: DataTableFilter<MaintenanceRow>[] = [
    {
      id: PAST_FILTER,
      label: t('filters.past.label'),
      defaultValue: 'hide',
      options: [
        { value: 'hide', label: t('filters.past.hide') },
        { value: 'show', label: t('filters.past.show') },
      ],
      expandingValues: ['show'],
      'data-cy': 'maintenance-past-filter',
    },
  ];
  const table = useTableUrlState({
    prefix: 'maintenance',
    defaultSort: { column: 'startTime', direction: 'ascending' },
    sortableColumns: SORTABLE_COLUMNS,
    filters,
  });
  const includePast = table.filters[PAST_FILTER] === 'show';

  const { data: maintenances, isLoading } = useFindMaintenances(
    {
      path: { resourceId },
      query: {
        includePast,
        includeActive: true,
        includeUpcoming: true,
        page: table.page,
        limit: PAGE_SIZE,
        ...toApiSort<MaintenanceSortField, SortDirection>(table.sort),
      },
    },
    undefined,
    {
      refetchInterval: 10000,
    },
  );

  const now = useNow();

  const maintenanceWithStatus = useMemo(
    () =>
      (maintenances?.data ?? []).map((maintenance: ResourceMaintenance): MaintenanceRow => {
        // The expected end never ends a maintenance: it is active until finished, also once overdue.
        const isActive = isMaintenanceActive(maintenance, now);
        const isPast = isMaintenancePast(maintenance);

        return {
          ...maintenance,
          isActive,
          isPast,
        };
      }),
    [maintenances?.data, now],
  );

  const cardActions: PageAction[] = [
    {
      key: 'manage-hub',
      label: t('actions.manageHub.label'),
      onPress: () => navigate(`/resources/${resourceId}/maintenance`),
      dataCy: 'manage-maintenance-button',
    },
    {
      key: 'create',
      label: t('actions.create.label'),
      icon: <PlusIcon className="w-4 h-4" />,
      variant: 'primary',
      renderTrigger: (triggerProps) => (
        <ResourceMaintenanceUpsertModal resourceId={resourceId}>
          {(open) => <Button {...triggerProps} onPress={open} />}
        </ResourceMaintenanceUpsertModal>
      ),
    },
  ];

  const flatActions = (
    <>
      <Button
        variant="ghost"
        size="sm"
        isIconOnly
        onPress={() => navigate(`/resources/${resourceId}/maintenance`)}
        data-cy="manage-maintenance-button"
        aria-label={t('actions.manageHub.label')}
      >
        <ExternalLinkIcon className="w-4 h-4" />
      </Button>
      {/* The compact list is not a table; its switch sets the same filter the table's dropdown does. */}
      <LabeledSwitch
        isSelected={includePast}
        onChange={(value) => table.setFilter(PAST_FILTER, value ? 'show' : 'hide')}
      >
        {t('filters.includePast')}
      </LabeledSwitch>
      <ResourceMaintenanceUpsertModal resourceId={resourceId}>
        {(open) => (
          <Button variant="primary" size="sm" isIconOnly onPress={open} aria-label={t('actions.create.label')}>
            <PlusIcon className="w-4 h-4" />
          </Button>
        )}
      </ResourceMaintenanceUpsertModal>
    </>
  );

  const columns: DataTableColumn<MaintenanceRow>[] = [
    {
      id: 'startTime',
      header: t('table.columns.start'),
      isRowHeader: true,
      sortable: true,
      cell: (maintenance) => <DateTimeDisplay date={maintenance.startTime} />,
    },
    {
      id: 'endTime',
      header: t('table.columns.end'),
      sortable: true,
      cell: (maintenance) => <MaintenanceEndDisplay maintenance={maintenance} now={now} fallback="—" />,
    },
    {
      id: 'reason',
      header: t('table.columns.reason'),
      cellClassName: 'overflow-hidden text-ellipsis',
      cell: (maintenance) => <MaintenanceReasonDisplay reason={maintenance.reason} />,
    },
    {
      id: 'createdBy',
      header: t('table.columns.createdBy'),
      cell: (maintenance) => maintenanceUserName(maintenance.createdByUser) ?? '—',
    },
    {
      id: 'completedBy',
      header: t('table.columns.completedBy'),
      cell: (maintenance) => maintenanceUserName(maintenance.completedByUser) ?? '—',
    },
    {
      id: 'completedAt',
      header: t('table.columns.completedAt'),
      sortable: true,
      cell: (maintenance) => (maintenance.completedAt ? <DateTimeDisplay date={maintenance.completedAt} /> : '—'),
    },
    {
      id: 'actions',
      header: null,
      isActions: true,
      cell: (maintenance) =>
        maintenance.isActive && (
          <MarkDoneModal resourceId={resourceId} maintenanceId={maintenance.id}>
            {(openMarkDone: () => void) => (
              <TableRowActions
                itemName={formatReason(maintenance.reason)}
                actions={[
                  {
                    key: 'mark-done',
                    label: t('actions.markDone.title'),
                    icon: CheckCircleIcon,
                    onPress: openMarkDone,
                  },
                ]}
              />
            )}
          </MarkDoneModal>
        ),
    },
  ];

  const tableContent = (
    <DataTable<MaintenanceRow>
      aria-label={t('table.ariaLabel')}
      columns={columns}
      rows={maintenances ? maintenanceWithStatus : undefined}
      rowProps={(maintenance) => ({
        className: cn(maintenance.isActive && 'border-l-8 border-l-warning', maintenance.isPast && 'line-through'),
      })}
      mode="server"
      state={table}
      filters={filters}
      pageSize={PAGE_SIZE}
      totalItems={maintenances?.total ?? 0}
      isLoading={isLoading}
    />
  );

  if (variant === 'flat') {
    return (
      <FlatSection
        icon={<ConstructionIcon className="w-4 h-4" />}
        title={t('title')}
        actions={flatActions}
        className={className}
        {...htmlProps}
      >
        {maintenanceWithStatus.length === 0 ? (
          <EmptyState />
        ) : (
          <ul className="text-sm divide-y divide-divider">
            {maintenanceWithStatus.map((maintenance) => (
              <li
                key={maintenance.id}
                className={cn(
                  'flex items-start justify-between gap-3 py-2',
                  maintenance.isActive && 'border-l-4 border-l-warning pl-2',
                  maintenance.isPast && 'line-through opacity-60',
                )}
              >
                <div className="flex-1 min-w-0">
                  {/* Wraps rather than truncates, so the Overdue chip after the end is never cut off. */}
                  <div className="text-foreground-700 text-xs flex flex-wrap items-center gap-x-1">
                    <DateTimeDisplay date={maintenance.startTime} />
                    {maintenance.endTime && (
                      <>
                        {' – '}
                        <MaintenanceEndDisplay maintenance={maintenance} now={now} />
                      </>
                    )}
                  </div>
                  <div className="text-foreground truncate">
                    <MaintenanceReasonDisplay reason={maintenance.reason} />
                  </div>
                </div>
                {maintenance.isActive && (
                  <MarkDoneModal resourceId={resourceId} maintenanceId={maintenance.id}>
                    {(openMarkDone: () => void) => (
                      <Button
                        variant="tertiary"
                        isIconOnly
                        onPress={openMarkDone}
                        aria-label={t('actions.markDone.title')}
                      >
                        <CheckCircleIcon className="w-4 h-4" />
                      </Button>
                    )}
                  </MarkDoneModal>
                )}
              </li>
            ))}
          </ul>
        )}
      </FlatSection>
    );
  }

  return (
    <Card className={className} {...htmlProps}>
      <Card.Header>
        <PageHeader title={t('title')} icon={<ConstructionIcon />} noMargin actions={cardActions} />
      </Card.Header>

      <Card.Content>{tableContent}</Card.Content>
    </Card>
  );
}
