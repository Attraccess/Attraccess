import { plainToInstance } from 'class-transformer';
import { validate } from 'class-validator';
import { FindManyProjectsQueryDto } from './find-many-query.dto';

async function invalidProperties(query: Record<string, unknown>) {
  return (await validate(plainToInstance(FindManyProjectsQueryDto, query))).map((error) => error.property).sort();
}

describe('FindManyProjectsQueryDto', () => {
  it('accepts no sort and name or createdAt in both directions', async () => {
    expect(await invalidProperties({})).toEqual([]);
    for (const sortBy of ['name', 'createdAt']) {
      expect(await invalidProperties({ sortBy, sortDirection: 'asc' })).toEqual([]);
      expect(await invalidProperties({ sortBy, sortDirection: 'desc' })).toEqual([]);
    }
  });

  it('rejects an unknown field or direction', async () => {
    expect(await invalidProperties({ sortBy: 'foo' })).toEqual(['sortBy']);
    expect(await invalidProperties({ sortBy: 'owner' })).toEqual(['sortBy']);
    expect(await invalidProperties({ sortBy: 'name', sortDirection: 'DESC' })).toEqual(['sortDirection']);
  });

  it('keeps the paging defaults', async () => {
    const dto = plainToInstance(FindManyProjectsQueryDto, { search: 'laser' });
    expect(dto).toMatchObject({ page: 1, limit: 10, includeArchived: false, search: 'laser' });
    expect(await invalidProperties({ limit: '101' })).toEqual(['limit']);
  });
});
