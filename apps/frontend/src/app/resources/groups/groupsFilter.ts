export type GroupFilter = 'all' | 'assigned' | 'available';

export interface FilterAndSortGroupsArgs<G extends { id: number; name: string }> {
  groups: readonly G[];
  assignedIds: ReadonlySet<number>;
  filter: GroupFilter;
}

/**
 * The groups of the chosen filter, alphabetically. The table's default sort (assigned first) keeps this order within
 * each bucket; its search field narrows further.
 */
export function filterAndSortGroups<G extends { id: number; name: string }>({
  groups,
  assignedIds,
  filter,
}: FilterAndSortGroupsArgs<G>): G[] {
  const matchFilter = (g: G) => {
    if (filter === 'assigned') return assignedIds.has(g.id);
    if (filter === 'available') return !assignedIds.has(g.id);
    return true;
  };

  return groups.filter(matchFilter).sort((a, b) => a.name.localeCompare(b.name));
}
