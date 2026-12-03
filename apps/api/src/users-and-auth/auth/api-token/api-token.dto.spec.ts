import { plainToInstance } from 'class-transformer';
import { validate } from 'class-validator';
import { ListApiTokensQueryDto } from './api-token.dto';

const invalid = async (query: Record<string, unknown>) =>
  (await validate(plainToInstance(ListApiTokensQueryDto, query))).map((error) => error.property);

describe('ListApiTokensQueryDto', () => {
  it('accepts a name search and the token sort fields in both directions', async () => {
    expect(await invalid({ search: 'ci', sortBy: 'lastUsedAt', sortDirection: 'desc' })).toEqual([]);
    expect(await invalid({ sortBy: 'expiresAt' })).toEqual([]);
  });

  it('rejects unknown sort fields and directions', async () => {
    expect(await invalid({ sortBy: 'tokenHash' })).toEqual(['sortBy']);
    expect(await invalid({ sortBy: 'name', sortDirection: 'ascending' })).toEqual(['sortDirection']);
  });
});
