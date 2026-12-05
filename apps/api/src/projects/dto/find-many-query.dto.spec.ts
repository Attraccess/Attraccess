import { plainToInstance } from 'class-transformer';
import { validate } from 'class-validator';
import { FindManyProjectsQueryDto } from './find-many-query.dto';

// The shared sort cases (no sort, both directions, unknown field or direction) run in types/history-sort-dtos.spec.ts.
async function invalidProperties(query: Record<string, unknown>) {
  return (await validate(plainToInstance(FindManyProjectsQueryDto, query))).map((error) => error.property).sort();
}

describe('FindManyProjectsQueryDto', () => {
  it('sorts by creation date too, but not by owner', async () => {
    expect(await invalidProperties({ sortBy: 'createdAt', sortDirection: 'desc' })).toEqual([]);
    expect(await invalidProperties({ sortBy: 'owner' })).toEqual(['sortBy']);
  });

  it('keeps the paging defaults', async () => {
    const dto = plainToInstance(FindManyProjectsQueryDto, { search: 'laser' });
    expect(dto).toMatchObject({ page: 1, limit: 10, includeArchived: false, search: 'laser' });
    expect(await invalidProperties({ limit: '101' })).toEqual(['limit']);
  });
});
