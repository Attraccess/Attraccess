import { Button, ButtonGroup } from '@heroui/react';
import { PlusIcon } from 'lucide-react';
import type { GroupFilter } from './groupsFilter';

export interface GroupsToolbarProps {
  filter: GroupFilter;
  onFilterChange: (value: GroupFilter) => void;
  filterLabels: { all: string; assigned: string; available: string };
  assignedCount: number;
  availableCount: number;
  newGroupLabel: string;
  onNewGroup: () => void;
}

interface ChipDef {
  value: GroupFilter;
  label: string;
  badge?: number;
}

export function GroupsToolbar({
  filter,
  onFilterChange,
  filterLabels,
  assignedCount,
  availableCount,
  newGroupLabel,
  onNewGroup,
}: Readonly<GroupsToolbarProps>) {
  const chips: ChipDef[] = [
    { value: 'all', label: filterLabels.all },
    { value: 'assigned', label: filterLabels.assigned, badge: assignedCount },
    { value: 'available', label: filterLabels.available, badge: availableCount },
  ];

  // Sits next to the table's search field. Stacked below sm: the filter ButtonGroup can't shrink below its ~275px
  // min-content (nowrap buttons), so a single wrapping row overlaps the New-group button on phones.
  return (
    <div className="flex flex-col gap-3 sm:flex-row sm:flex-wrap sm:items-center sm:justify-between flex-1">
      <div className="flex flex-wrap items-center gap-2 sm:gap-3 flex-1 min-w-0">
        <ButtonGroup size="sm" data-cy="resource-groups-filter">
          {chips.map((c) => (
            <Button
              key={c.value}
              variant={filter === c.value ? 'primary' : 'ghost'}
              onPress={() => onFilterChange(c.value)}
              data-cy={`resource-groups-filter-${c.value}`}
              aria-pressed={filter === c.value}
            >
              {c.label}
              {typeof c.badge === 'number' ? ` · ${c.badge}` : ''}
            </Button>
          ))}
        </ButtonGroup>
      </div>
      <Button variant="secondary" size="sm" onPress={onNewGroup} data-cy="resource-groups-new-group-button">
        <PlusIcon size={16} />
        {newGroupLabel}
      </Button>
    </div>
  );
}
