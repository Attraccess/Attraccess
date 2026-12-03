import '@testing-library/jest-dom/vitest';
import { describe, it, expect } from 'vitest';
import { filterAndSortGroups } from './groupsFilter';

type G = { id: number; name: string };

const groups: G[] = [
  { id: 1, name: 'Bravo' },
  { id: 2, name: 'alpha' },
  { id: 3, name: 'Charlie' },
  { id: 4, name: 'delta' },
];
const assigned = new Set([2, 3]);

describe('filterAndSortGroups', () => {
  it('returns every group alphabetically for filter=all', () => {
    const out = filterAndSortGroups({ groups, assignedIds: assigned, filter: 'all' });
    expect(out.map((g) => g.id)).toEqual([2, 1, 3, 4]);
  });

  it('returns only assigned, alphabetical for filter=assigned', () => {
    const out = filterAndSortGroups({ groups, assignedIds: assigned, filter: 'assigned' });
    expect(out.map((g) => g.id)).toEqual([2, 3]);
  });

  it('returns only available, alphabetical for filter=available', () => {
    const out = filterAndSortGroups({ groups, assignedIds: assigned, filter: 'available' });
    expect(out.map((g) => g.id)).toEqual([1, 4]);
  });
});
