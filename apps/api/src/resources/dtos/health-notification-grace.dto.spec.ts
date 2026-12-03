import 'reflect-metadata';
import { plainToInstance } from 'class-transformer';
import { validate } from 'class-validator';
import { UpdateResourceDto } from './updateResource.dto';
import { CreateResourceDto } from './createResource.dto';

async function errorsFor(dto: new () => object, healthNotificationGracePeriodSeconds: unknown) {
  const instance = plainToInstance(dto, { name: 'Laser', healthNotificationGracePeriodSeconds });
  const errors = await validate(instance, { skipMissingProperties: false });
  return errors.filter((e) => e.property === 'healthNotificationGracePeriodSeconds');
}

describe.each([
  ['UpdateResourceDto', UpdateResourceDto],
  ['CreateResourceDto', CreateResourceDto],
])('%s healthNotificationGracePeriodSeconds', (_name, dto) => {
  it.each([0, '0', '60', '86400'])('accepts %p', async (value) => {
    expect(await errorsFor(dto, value)).toHaveLength(0);
  });

  it('accepts an omitted value', async () => {
    expect(await errorsFor(dto, undefined)).toHaveLength(0);
  });

  it.each(['-1', '86401', '2.5', 'abc', '', 'null', null])('rejects %p', async (value) => {
    expect(await errorsFor(dto, value)).toHaveLength(1);
  });
});
