import '@testing-library/jest-dom/vitest';
import { describe, it, expect } from 'vitest';
import { matchesGroupFilter, sortGroupsByName } from './groupsFilter';

describe('sortGroupsByName', () => {
  it('returns every group alphabetically, ignoring case, without changing the input', () => {
    const groups = [
      { id: 1, name: 'Bravo' },
      { id: 2, name: 'alpha' },
      { id: 3, name: 'Charlie' },
    ];
    expect(sortGroupsByName(groups).map((g) => g.id)).toEqual([2, 1, 3]);
    expect(groups.map((g) => g.id)).toEqual([1, 2, 3]);
  });
});

describe('matchesGroupFilter', () => {
  it('takes every group for "all", only assigned or only available ones otherwise', () => {
    expect([true, false].map((assigned) => matchesGroupFilter(assigned, 'all'))).toEqual([true, true]);
    expect([true, false].map((assigned) => matchesGroupFilter(assigned, 'assigned'))).toEqual([true, false]);
    expect([true, false].map((assigned) => matchesGroupFilter(assigned, 'available'))).toEqual([false, true]);
  });
});
