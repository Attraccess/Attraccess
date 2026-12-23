import type { ListSort } from '@attraccess/application-models';
import type { SelectQueryBuilder } from 'typeorm';
import { applyListSort, type ListSortColumns } from './list-sort';

type Field = 'id' | 'position' | 'endTime' | 'name' | 'nickname';

const COLUMNS: ListSortColumns<Field> = {
  id: 'row.id',
  position: 'row.position',
  endTime: { expression: 'row.endTime', nullable: true },
  name: { expression: 'row.name', text: true },
  nickname: { expression: 'row.nickname', text: true, nullable: true },
};

interface FakeBuilder {
  addSelect: jest.Mock;
  orderBy: jest.Mock;
  addOrderBy: jest.Mock;
}

function fakeBuilder(): FakeBuilder {
  const builder = { addSelect: jest.fn(), orderBy: jest.fn(), addOrderBy: jest.fn() };
  builder.orderBy.mockReturnValue(builder);
  builder.addOrderBy.mockReturnValue(builder);
  return builder;
}

const apply = (builder: FakeBuilder, sort: ListSort<Field>) =>
  applyListSort(builder as unknown as SelectQueryBuilder<object>, sort, COLUMNS, 'row.id');

describe('applyListSort', () => {
  it('leaves the builder alone without a sort field', () => {
    const builder = fakeBuilder();
    expect(apply(builder, {})).toBe(false);
    expect(builder.orderBy).not.toHaveBeenCalled();
    expect(builder.addSelect).not.toHaveBeenCalled();
  });

  it('ignores a field that is not in the column map', () => {
    const builder = fakeBuilder();
    expect(apply(builder, { sortBy: 'toString' as Field })).toBe(false);
    expect(builder.orderBy).not.toHaveBeenCalled();
    expect(builder.addSelect).not.toHaveBeenCalled();
  });

  it.each([
    ['asc', 'ASC'],
    ['desc', 'DESC'],
  ] as const)('orders a NOT NULL column %s without NULLS LAST, then by id', (sortDirection, direction) => {
    const builder = fakeBuilder();
    expect(apply(builder, { sortBy: 'position', sortDirection })).toBe(true);
    expect(builder.orderBy).toHaveBeenCalledWith('row.position', direction);
    expect(builder.addSelect).not.toHaveBeenCalled();
    expect(builder.orderBy.mock.calls[0]).toHaveLength(2);
    expect(builder.addOrderBy).toHaveBeenCalledWith('row.id', direction);
  });

  it.each([
    ['asc', 'ASC'],
    ['desc', 'DESC'],
  ] as const)('orders a nullable column %s with empty values last, then by id', (sortDirection, direction) => {
    const builder = fakeBuilder();
    expect(apply(builder, { sortBy: 'endTime', sortDirection })).toBe(true);
    expect(builder.orderBy).toHaveBeenCalledWith('row.endTime', direction, 'NULLS LAST');
    expect(builder.addOrderBy).toHaveBeenCalledWith('row.id', direction);
  });

  it.each([
    ['name', []],
    ['nickname', ['NULLS LAST']],
  ] as const)('orders the text column %s by its collated expression', (sortBy, nulls) => {
    const builder = fakeBuilder();
    expect(apply(builder, { sortBy, sortDirection: 'desc' })).toBe(true);
    expect(builder.addSelect).toHaveBeenCalledWith(`row.${sortBy} COLLATE "list_sort_ci_ai"`, 'list_sort_text');
    expect(builder.orderBy.mock.calls[0]).toEqual(['list_sort_text', 'DESC', ...nulls]);
    expect(builder.addOrderBy).toHaveBeenCalledWith('row.id', 'DESC');
  });

  it('defaults to ascending and adds no tie-breaker when sorting by the id itself', () => {
    const builder = fakeBuilder();
    expect(apply(builder, { sortBy: 'id' })).toBe(true);
    expect(builder.orderBy).toHaveBeenCalledWith('row.id', 'ASC');
    expect(builder.addOrderBy).not.toHaveBeenCalled();
  });
});
