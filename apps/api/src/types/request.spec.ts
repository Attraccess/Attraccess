import { plainToInstance } from 'class-transformer';
import { validate } from 'class-validator';
import { IntersectionType } from '@nestjs/swagger';
import { PaginationOptionsDto, SortOptionsDto } from './request';

class ThingsQueryDto extends IntersectionType(
  PaginationOptionsDto,
  SortOptionsDto(['name', 'createdAt'], 'ThingSortField'),
) {}

async function errorsOf(query: Record<string, unknown>) {
  const errors = await validate(plainToInstance(ThingsQueryDto, query));
  return errors.map((error) => error.property).sort();
}

describe('SortOptionsDto', () => {
  it('accepts no sort, and whitelisted fields in both directions', async () => {
    expect(await errorsOf({})).toEqual([]);
    expect(await errorsOf({ sortBy: 'name' })).toEqual([]);
    expect(await errorsOf({ sortBy: 'createdAt', sortDirection: 'desc', page: '2' })).toEqual([]);
  });

  it('rejects unknown fields and directions', async () => {
    expect(await errorsOf({ sortBy: 'password' })).toEqual(['sortBy']);
    expect(await errorsOf({ sortBy: 'name', sortDirection: 'up' })).toEqual(['sortDirection']);
    expect(await errorsOf({ sortBy: 'name; DROP TABLE user', sortDirection: 'DESC' })).toEqual([
      'sortBy',
      'sortDirection',
    ]);
  });

  it('keeps the pagination defaults when combined', () => {
    const query = plainToInstance(ThingsQueryDto, { sortBy: 'name' });
    expect(query).toMatchObject({ page: 1, limit: 10, sortBy: 'name' });
  });
});
