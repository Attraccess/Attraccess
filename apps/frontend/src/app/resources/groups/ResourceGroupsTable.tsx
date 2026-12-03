import type { ReactNode } from 'react';
import { FolderOpenIcon, MinusIcon, PlusIcon } from 'lucide-react';
import { Button, DataTable, DataTableColumn, TableRowActions, useTranslations } from '@attraccess/plugins-frontend-ui';
import type { ResourceGroup } from '@attraccess/react-query-client';
import en from './en.json';
import de from './de.json';

interface ResourceGroupsTableProps {
  groups: ResourceGroup[];
  assignedIds: ReadonlySet<number>;
  pendingGroupIds: ReadonlySet<number>;
  resourceName: string;
  emptyMessage: string;
  onToggle: (group: ResourceGroup) => void;
  /** The filter chips and the New-group button, next to the search field. */
  toolbar: ReactNode;
  /** A filter chip other than "All" is active. */
  isFiltered: boolean;
  onClearFilters: () => void;
}

/** Lists resource groups with a button each to add or remove the resource; assigned groups first by default. */
export function ResourceGroupsTable(props: Readonly<ResourceGroupsTableProps>) {
  const { groups, assignedIds, pendingGroupIds, resourceName, emptyMessage, onToggle } = props;
  const { t } = useTranslations({ de, en });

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
      search={{ placeholder: t('search.placeholder') }}
      toolbar={props.toolbar}
      isFiltered={props.isFiltered}
      onClearFilters={props.onClearFilters}
      urlPrefix="groups"
      defaultSort={{ column: 'assigned', direction: 'descending' }}
      dependencies={[assignedIds, pendingGroupIds]}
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
