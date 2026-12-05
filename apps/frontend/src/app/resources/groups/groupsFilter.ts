export type GroupFilter = 'all' | 'assigned' | 'available';

export const GROUP_FILTERS: readonly GroupFilter[] = ['all', 'assigned', 'available'];

/** Whether a group with this assignment belongs to the chosen filter ("all" takes every group). */
export function matchesGroupFilter(isAssigned: boolean, filter: string): boolean {
  if (filter === 'assigned') return isAssigned;
  if (filter === 'available') return !isAssigned;
  return true;
}

/**
 * The groups alphabetically. The table's default sort (assigned first) keeps this order within each bucket; its
 * filter and search field narrow it.
 */
export function sortGroupsByName<G extends { name: string }>(groups: readonly G[]): G[] {
  return [...groups].sort((a, b) => a.name.localeCompare(b.name));
}
