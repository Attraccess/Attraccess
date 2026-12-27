// @vitest-environment jsdom
import { describe, expect, it } from 'vitest';
import type { DataTableColumn } from '@attraccess/plugins-frontend-ui';
import type { LibraryEntry } from '../../../shared/slicer/types';
import { libraryFilters, libraryPage } from './libraryPage';

const entry = (id: number, name: string, userId: number, printerIds: number[]): LibraryEntry => ({
  kind: 'model',
  id,
  name,
  userId,
  owner: userId === 7 ? null : `user ${userId}`,
  lastUsedAt: `2026-01-0${id}T10:00:00.000Z`,
  colors: 1,
  printers: printerIds.map((printerId) => ({ printerId, name: `printer ${printerId}`, state: 'ready' })),
});

const entries = [entry(1, 'gear', 7, [3]), entry(2, 'box', 7, []), entry(3, 'lid', 8, [3])];
const columns: DataTableColumn<LibraryEntry>[] = [
  { id: 'name', header: 'Name', sortable: true, searchable: true, sortValue: (item) => item.name },
];
const filtersFor = (manager: boolean) =>
  libraryFilters({ t: (key) => key, printers: [{ id: 3, name: 'A1' }], entries, manager, userId: 7 });
const page = (filters: Record<string, string>, options: { manager?: boolean; query?: string; number?: number } = {}) =>
  libraryPage(entries, {
    columns,
    filters: filtersFor(options.manager ?? false),
    state: {
      debouncedQuery: options.query ?? '',
      filters,
      sort: { column: 'name', direction: 'ascending' },
      page: options.number ?? 1,
    },
    language: 'en',
    size: 2,
  });
const names = (result: ReturnType<typeof page>) => result.shown.map((item) => item.name);

describe('the page of the file list', () => {
  it('is sorted and paged', () => {
    expect(names(page({}))).toEqual(['box', 'gear']);
    expect(names(page({}, { number: 2 }))).toEqual(['lid']);
    expect(page({}).total).toBe(3);
  });

  it('is narrowed by the printer and the search', () => {
    expect(names(page({ printer: '3' }))).toEqual(['gear', 'lid']);
    expect(names(page({ printer: '3' }, { query: 'li' }))).toEqual(['lid']);
  });

  it('starts with their own files for who manages the printers, and can show another person or everybody', () => {
    expect(names(page({}, { manager: true }))).toEqual(['box', 'gear']);
    expect(names(page({ owner: '8' }, { manager: true }))).toEqual(['lid']);
    expect(page({ owner: 'all' }, { manager: true }).total).toBe(3);
    expect(filtersFor(true)[1].options.map((option) => option.label)).toContain('user 8');
  });
});
