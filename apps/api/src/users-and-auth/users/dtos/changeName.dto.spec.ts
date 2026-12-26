import { plainToInstance } from 'class-transformer';
import { validate } from 'class-validator';
import { ChangeNameDto } from './changeName.dto';

const check = async (payload: object) => {
  const dto = plainToInstance(ChangeNameDto, payload);
  return { dto, errors: await validate(dto) };
};

describe('ChangeNameDto', () => {
  it('accepts null and blank to clear a name', async () => {
    expect((await check({ firstName: null, lastName: '   ' })).errors).toEqual([]);
  });

  it('refuses a missing key instead of clearing that name', async () => {
    expect((await check({})).errors.map((error) => error.property)).toEqual(['firstName', 'lastName']);
    expect((await check({ firstName: 'Ada' })).errors.map((error) => error.property)).toEqual(['lastName']);
  });

  it('counts a character outside the BMP once', async () => {
    expect((await check({ firstName: '😀'.repeat(100), lastName: null })).errors).toEqual([]);
  });

  it('refuses non-string names', async () => {
    expect((await check({ firstName: 5, lastName: null })).errors).toHaveLength(1);
  });
});
