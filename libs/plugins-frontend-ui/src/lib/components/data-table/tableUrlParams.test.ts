import { describe, expect, it } from 'vitest';
import { parsePage, parseSort, serializeSort, tableUrlKeys } from './tableUrlParams';

const defaultSort = { column: 'name', direction: 'ascending' } as const;

describe('table URL params', () => {
  it('prefixes keys per table', () => {
    expect(tableUrlKeys()).toEqual({ sort: 'sort', query: 'q', page: 'page' });
    expect(tableUrlKeys('roles')).toEqual({ sort: 'roles.sort', query: 'roles.q', page: 'roles.page' });
  });

  it('round-trips a sort', () => {
    const sort = { column: 'createdAt', direction: 'descending' } as const;
    expect(parseSort(serializeSort(sort), {})).toEqual(sort);
    expect(serializeSort(defaultSort)).toBe('name:asc');
  });

  it('falls back to the default for invalid sorts', () => {
    for (const value of [null, '', 'name', 'name:up', ':asc', 'bogus:desc']) {
      expect(parseSort(value, { defaultSort, sortableColumns: ['name', 'email'] })).toEqual(defaultSort);
    }
    expect(parseSort('email:desc', { defaultSort, sortableColumns: ['name', 'email'] })).toEqual({
      column: 'email',
      direction: 'descending',
    });
  });

  it('reads positive integer pages only', () => {
    expect(parsePage('3')).toBe(3);
    for (const value of [null, '', '0', '-2', '1.5', 'abc', '99999999999999999999']) expect(parsePage(value)).toBe(1);
  });
});
