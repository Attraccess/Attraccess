import { ValidationPipe } from '@nestjs/common';
import { ListResourcesDto } from './listResources.dto';

describe('ListResourcesDto', () => {
  // The options of the global pipe in main.bootstrap.ts
  const pipe = new ValidationPipe({
    whitelist: true,
    transform: true,
    transformOptions: { enableImplicitConversion: true },
  });
  const parse = (value: object) => pipe.transform(value, { type: 'query', metatype: ListResourcesDto });

  it('reads one id and several ids as a list', async () => {
    expect(await parse({ ids: '4' })).toMatchObject({ ids: [4] });
    expect(await parse({ ids: ['4', '5'] })).toMatchObject({ ids: [4, 5] });
    expect((await parse({})).ids).toBeUndefined();
  });

  it.each([['3000000000'], ['0'], ['x'], ['']])('refuses the id "%s"', async (ids) => {
    await expect(parse({ ids })).rejects.toThrow();
  });
});
