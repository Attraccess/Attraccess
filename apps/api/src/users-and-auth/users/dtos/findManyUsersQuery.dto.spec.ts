import { plainToInstance } from 'class-transformer';
import { validate } from 'class-validator';
import { FindManyUsersQueryDto } from './findManyUsersQuery.dto';

describe('FindManyUsersQueryDto', () => {
  it.each(['emailVerified', 'ssoProviderNone', 'hasSsoProvider'] as const)(
    'rejects invalid %s boolean values',
    async (property) => {
      const query = plainToInstance(FindManyUsersQueryDto, { [property]: 'invalid' });

      const errors = await validate(query);

      expect(errors).toEqual(
        expect.arrayContaining([
          expect.objectContaining({
            property,
            constraints: expect.objectContaining({ isBoolean: expect.any(String) }),
          }),
        ]),
      );
    },
  );

  it.each([
    ['emailVerified', 'true', true],
    ['emailVerified', 'false', false],
    ['ssoProviderNone', 'true', true],
    ['ssoProviderNone', 'false', false],
    ['hasSsoProvider', 'true', true],
    ['hasSsoProvider', 'false', false],
  ] as const)('transforms valid %s=%s boolean values with implicit conversion', async (property, value, expected) => {
    const query = plainToInstance(FindManyUsersQueryDto, { [property]: value }, { enableImplicitConversion: true });

    expect(query[property]).toBe(expected);
    expect(await validate(query)).toHaveLength(0);
  });

  it.each(['excludeRoleIds', 'excludeSsoProviderIds'] as const)(
    'transforms repeated %s values into positive integer arrays',
    async (property) => {
      const query = plainToInstance(FindManyUsersQueryDto, { [property]: ['2', '4'] });

      expect(query[property]).toEqual([2, 4]);
      expect(await validate(query)).toHaveLength(0);
    },
  );

  it.each(['excludeRoleIds', 'excludeSsoProviderIds'] as const)('rejects non-positive %s values', async (property) => {
    const query = plainToInstance(FindManyUsersQueryDto, { [property]: ['0'] });

    const errors = await validate(query);

    expect(errors).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ property, constraints: expect.objectContaining({ min: expect.any(String) }) }),
      ]),
    );
  });

  it.each(['ids', 'roleIds', 'excludeRoleIds', 'ssoProviderIds', 'excludeSsoProviderIds'] as const)(
    'rejects malformed %s values with numeric prefixes',
    async (property) => {
      const query = plainToInstance(FindManyUsersQueryDto, { [property]: ['2junk'] });

      const errors = await validate(query);

      expect(errors).toEqual(
        expect.arrayContaining([
          expect.objectContaining({ property, constraints: expect.objectContaining({ isInt: expect.any(String) }) }),
        ]),
      );
    },
  );
});

describe('FindManyUsersQueryDto sorting', () => {
  const invalid = async (query: Record<string, unknown>) =>
    (await validate(plainToInstance(FindManyUsersQueryDto, query))).map((error) => error.property);

  it('accepts the user sort fields in both directions and rejects anything else', async () => {
    expect(await invalid({ sortBy: 'name', sortDirection: 'desc' })).toEqual([]);
    expect(await invalid({ sortBy: 'externalIdentifier', sortDirection: 'asc' })).toEqual([]);
    expect(await invalid({ sortBy: 'password' })).toEqual(['sortBy']);
    expect(await invalid({ sortBy: 'name', sortDirection: 'DESC' })).toEqual(['sortDirection']);
  });
});
