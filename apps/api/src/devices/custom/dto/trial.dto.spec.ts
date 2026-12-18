import { plainToInstance } from 'class-transformer';
import { validate } from 'class-validator';
import { TestCustomDeviceActionDto } from './trial.dto';

/** The API converts types implicitly; an action of a lock must still only be confirmed by the boolean `true`. */
const check = async (confirmed?: unknown) => {
  const body = { definition: {}, actionKey: 'open', ...(confirmed === undefined ? {} : { confirmed }) };
  const dto = plainToInstance(TestCustomDeviceActionDto, body, { enableImplicitConversion: true });
  return { dto, errors: await validate(dto) };
};

describe('TestCustomDeviceActionDto', () => {
  it('takes the boolean true as it is, and no confirmation at all', async () => {
    await expect(check(true)).resolves.toMatchObject({ dto: { confirmed: true }, errors: [] });
    const { dto, errors } = await check();
    expect(errors).toEqual([]);
    expect(dto.confirmed).toBeUndefined();
  });

  it.each([['true'], ['false'], [1], [0], ['1']])('does not let %p count as a confirmation', async (value) => {
    const { errors } = await check(value);
    expect(errors.map((error) => error.property)).toContain('confirmed');
  });
});
