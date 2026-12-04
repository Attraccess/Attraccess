import { describe, expect, it } from 'vitest';
import { filterRows } from './filterRows';
import { sortRows } from './sortRows';
import type { DataTableColumn } from './types';

interface Row {
  id: number;
  name: string | null;
  count?: number;
  at?: Date | null;
}

const columns: DataTableColumn<Row>[] = [
  { id: 'name', header: 'Name', sortable: true, searchable: true, sortValue: (row) => row.name },
  { id: 'count', header: 'Count', sortable: true, sortValue: (row) => row.count },
  { id: 'at', header: 'At', sortable: true, sortValue: (row) => row.at },
  { id: 'plain', header: 'Plain' },
];
const ids = (rows: Row[]) => rows.map((row) => row.id);

describe('sortRows', () => {
  it('sorts strings locale-aware and numerically', () => {
    const rows: Row[] = [
      { id: 1, name: 'Laser 10' },
      { id: 2, name: 'laser 2' },
      { id: 3, name: 'Äpfel' },
      { id: 4, name: 'Zange' },
    ];
    expect(ids(sortRows(rows, columns, { column: 'name', direction: 'ascending' }, 'de'))).toEqual([3, 2, 1, 4]);
    expect(ids(sortRows(rows, columns, { column: 'name', direction: 'descending' }, 'de'))).toEqual([4, 1, 2, 3]);
  });

  it('puts empty values last in both directions and keeps equal rows in order', () => {
    const rows: Row[] = [
      { id: 1, name: null, count: 2 },
      { id: 2, name: 'b', count: 1 },
      { id: 3, name: '', count: 2 },
      { id: 4, name: 'a' },
    ];
    expect(ids(sortRows(rows, columns, { column: 'name', direction: 'ascending' }))).toEqual([4, 2, 1, 3]);
    expect(ids(sortRows(rows, columns, { column: 'name', direction: 'descending' }))).toEqual([2, 4, 1, 3]);
    expect(ids(sortRows(rows, columns, { column: 'count', direction: 'descending' }))).toEqual([1, 3, 2, 4]);
  });

  it('sorts numbers and dates by value', () => {
    const rows: Row[] = [
      { id: 1, name: 'x', count: 10, at: new Date('2026-01-02') },
      { id: 2, name: 'x', count: 9, at: new Date('2025-12-31') },
      { id: 3, name: 'x', count: 100, at: null },
    ];
    expect(ids(sortRows(rows, columns, { column: 'count', direction: 'ascending' }))).toEqual([2, 1, 3]);
    expect(ids(sortRows(rows, columns, { column: 'at', direction: 'descending' }))).toEqual([1, 2, 3]);
  });

  it('uses a custom comparison and leaves the order alone for unknown or unsortable columns', () => {
    const rows: Row[] = [
      { id: 1, name: 'a' },
      { id: 2, name: 'b' },
    ];
    const custom: DataTableColumn<Row>[] = [{ id: 'id', header: 'Id', sortable: true, compare: (a, b) => b.id - a.id }];
    expect(ids(sortRows(rows, custom, { column: 'id', direction: 'ascending' }))).toEqual([2, 1]);
    expect(ids(sortRows(rows, columns, { column: 'plain', direction: 'descending' }))).toEqual([1, 2]);
    expect(ids(sortRows(rows, columns, { column: 'missing', direction: 'descending' }))).toEqual([1, 2]);
    expect(ids(sortRows(rows, columns, undefined))).toEqual([1, 2]);
  });
});

describe('filterRows', () => {
  const rows: Row[] = [
    { id: 1, name: 'Laser Cutter' },
    { id: 2, name: '3D Printer' },
    { id: 3, name: null },
  ];

  it('matches every word case-insensitively over searchable columns and extra fields', () => {
    expect(ids(filterRows(rows, columns, 'laser'))).toEqual([1]);
    expect(ids(filterRows(rows, columns, ' cutter LASER '))).toEqual([1]);
    expect(ids(filterRows(rows, columns, 'laser printer'))).toEqual([]);
    expect(ids(filterRows(rows, columns, ''))).toEqual([1, 2, 3]);
    expect(ids(filterRows(rows, columns, '3', (row) => [row.id]))).toEqual([2, 3]);
  });
});
