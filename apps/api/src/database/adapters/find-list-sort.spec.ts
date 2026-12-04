import { findListSortOrder } from './find-list-sort';

interface Row {
  id: number;
  name: string;
  endTime: Date | null;
}

type Field = 'id' | 'name' | 'endTime';

const PROPERTIES = {
  id: 'id',
  name: 'name',
  endTime: { property: 'endTime', nullable: true },
} as const;

describe('findListSortOrder', () => {
  it('returns undefined without a sort field or for a field outside the map', () => {
    expect(findListSortOrder<Row, Field>({}, PROPERTIES)).toBeUndefined();
    expect(findListSortOrder<Row, Field>({ sortBy: 'toString' as Field }, PROPERTIES)).toBeUndefined();
  });

  it.each([
    ['asc', 'ASC'],
    ['desc', 'DESC'],
  ] as const)('orders a NOT NULL property %s without a nulls option, then by id', (sortDirection, direction) => {
    expect(findListSortOrder<Row, Field>({ sortBy: 'name', sortDirection }, PROPERTIES)).toEqual({
      name: direction,
      id: direction,
    });
  });

  it.each([
    ['asc', 'ASC'],
    ['desc', 'DESC'],
  ] as const)('orders a nullable property %s with empty values last, then by id', (sortDirection, direction) => {
    expect(findListSortOrder<Row, Field>({ sortBy: 'endTime', sortDirection }, PROPERTIES)).toEqual({
      endTime: { direction, nulls: 'LAST' },
      id: direction,
    });
  });

  it('adds no tie-breaker when sorting by the id itself', () => {
    expect(findListSortOrder<Row, Field>({ sortBy: 'id', sortDirection: 'desc' }, PROPERTIES)).toEqual({ id: 'DESC' });
  });
});
