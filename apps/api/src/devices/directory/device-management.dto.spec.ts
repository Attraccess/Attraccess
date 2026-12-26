import { plainToInstance } from 'class-transformer';
import { validate } from 'class-validator';
import { RenameDeviceDto, RunDeviceActionDto } from './device-management.dto';

/** The API converts types implicitly; a guarded action must still only accept the boolean `true`. */
const check = async (confirmed: unknown) => {
  const dto = plainToInstance(
    RunDeviceActionDto,
    { part: 'main', action: 'unlock', arguments: {}, confirmed },
    { enableImplicitConversion: true },
  );
  return { dto, errors: await validate(dto) };
};

describe('RunDeviceActionDto', () => {
  it('takes the boolean true as it is', async () => {
    const { dto, errors } = await check(true);
    expect(errors).toHaveLength(0);
    expect(dto.confirmed).toBe(true);
  });

  it.each([['true'], ['false'], [1], [0], ['1']])('does not let %p count as a confirmation', async (value) => {
    const { errors } = await check(value);
    expect(errors.map((e) => e.property)).toContain('confirmed');
  });

  it('leaves out an absent confirmation', async () => {
    const dto = plainToInstance(
      RunDeviceActionDto,
      { part: 'main', action: 'unlock', arguments: {} },
      { enableImplicitConversion: true },
    );
    expect(await validate(dto)).toHaveLength(0);
    expect(dto.confirmed).toBeUndefined();
  });
});

describe('RenameDeviceDto', () => {
  const rename = async (name: string) => {
    const dto = plainToInstance(RenameDeviceDto, { name }, { enableImplicitConversion: true });
    return { name: dto.name, errors: await validate(dto) };
  };

  it('takes a name without the spaces around it', async () => {
    expect(await rename('  Laser plug ')).toEqual({ name: 'Laser plug', errors: [] });
  });

  it('refuses a name of only spaces', async () => {
    expect((await rename('   ')).errors).toHaveLength(1);
  });
});
