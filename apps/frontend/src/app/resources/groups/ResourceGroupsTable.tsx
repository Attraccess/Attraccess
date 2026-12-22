import type { ReactNode } from 'react';
import { FolderOpenIcon, MinusIcon, PlusIcon } from 'lucide-react';
import {
  Button,
  DataTable,
  DataTableColumn,
  type DataTableErrorState,
  type DataTableFilter,
  TableRowActions,
  useTranslations,
} from '@attraccess/plugins-frontend-ui';
import type { ResourceGroup } from '@attraccess/react-query-client';
import en from './en.json';
import de from './de.json';
import { GROUP_FILTERS, matchesGroupFilter } from './groupsFilter';

interface ResourceGroupsTableProps {
  /** Empty while `isLoading` or `error` is set. */
  groups: ResourceGroup[];
  isLoading: boolean;
  error: DataTableErrorState | null;
  assignedIds: ReadonlySet<number>;
  pendingGroupIds: ReadonlySet<number>;
  resourceName: string;
  emptyMessage: string;
  onToggle: (group: ResourceGroup) => void;
  /** The New-group button, after the search field and the filter. */
  toolbar: ReactNode;
}

/** Lists resource groups with a button each to add or remove the resource; assigned groups first by default. */
export function ResourceGroupsTable(props: Readonly<ResourceGroupsTableProps>) {
  const { groups, assignedIds, pendingGroupIds, resourceName, emptyMessage, onToggle } = props;
  const { t } = useTranslations({ de, en });
  const assignedCount = groups.filter((group) => assignedIds.has(group.id)).length;
  // Unknown until both lists are there: no "0" on the options then.
  const counts: Record<string, number | undefined> =
    props.isLoading || props.error ? {} : { assigned: assignedCount, available: groups.length - assignedCount };
  const filters: DataTableFilter<ResourceGroup>[] = [
    {
      id: 'assignment',
      label: t('filter.label'),
      defaultValue: 'all',
      options: GROUP_FILTERS.map((value) => ({
        value,
        label: counts[value] === undefined ? t(`filter.${value}`) : `${t(`filter.${value}`)} · ${counts[value]}`,
      })),
      matches: (group, value) => matchesGroupFilter(assignedIds.has(group.id), value),
      'data-cy': 'resource-groups-filter',
    },
  ];

  const columns: DataTableColumn<ResourceGroup>[] = [
    {
      id: 'name',
      header: t('columns.name'),
      isRowHeader: true,
      sortable: true,
      searchable: true,
      sortValue: (group) => group.name,
      searchValue: (group) => [group.name, group.description],
      cell: (group) => {
        const isAssigned = assignedIds.has(group.id);
        const dotClass = isAssigned ? 'bg-success' : 'bg-default-300';
        const ringClass = isAssigned ? 'ring-success/30' : 'ring-default-300/30';
        return (
          <div className="flex items-center gap-2 min-w-0">
            <span
              aria-hidden
              className={`inline-block w-2.5 h-2.5 rounded-full ring-2 shrink-0 ${dotClass} ${ringClass}`}
            />
            <div className="min-w-0">
              <p className="truncate" title={group.name}>
                {group.name}
              </p>
              {group.description ? (
                <p className="text-xs text-default-500 truncate max-w-md" title={group.description}>
                  {group.description}
                </p>
              ) : null}
            </div>
          </div>
        );
      },
    },
    {
      id: 'assigned',
      header: t('columns.assigned'),
      sortable: true,
      sortValue: (group) => assignedIds.has(group.id),
      cell: (group) => {
        const isAssigned = assignedIds.has(group.id);
        const isPending = pendingGroupIds.has(group.id);
        return (
          <Button
            size="sm"
            variant={isAssigned ? 'danger-soft' : 'primary'}
            isDisabled={isPending}
            isPending={isPending}
            onPress={() => onToggle(group)}
            aria-label={t(isAssigned ? 'row.toggleOff' : 'row.toggleOn', { resource: resourceName, group: group.name })}
            data-cy={`resource-group-row-${group.id}-toggle`}
          >
            {isPending ? null : isAssigned ? <MinusIcon size={14} /> : <PlusIcon size={14} />}
            {t(isAssigned ? 'row.remove' : 'row.add')}
          </Button>
        );
      },
    },
    {
      id: 'actions',
      header: null,
      isActions: true,
      cell: (group) => (
        <TableRowActions
          itemName={group.name}
          actions={[
            {
              key: 'open',
              label: t('row.openGroup'),
              icon: FolderOpenIcon,
              href: `/resource-groups/${group.id}`,
              'data-cy': `resource-group-row-${group.id}-open`,
            },
          ]}
        />
      ),
    },
  ];

  return (
    <DataTable
      aria-label={t('table.ariaLabel')}
      columns={columns}
      rows={groups}
      isLoading={props.isLoading}
      error={props.error}
      search={{ placeholder: t('search.placeholder') }}
      filters={filters}
      toolbar={props.toolbar}
      urlPrefix="groups"
      defaultSort={{ column: 'assigned', direction: 'descending' }}
      dependencies={[assignedIds, pendingGroupIds]}
      getRowHref={(group) => `/resource-groups/${group.id}`}
      rowProps={(group) =>
        ({
          'data-cy': `resource-group-row-${group.id}`,
          'data-assigned': assignedIds.has(group.id) ? 'true' : 'false',
        }) as { 'data-cy': string }
      }
      emptyMessage={emptyMessage}
      data-cy="resource-groups-list"
    />
  );
}
