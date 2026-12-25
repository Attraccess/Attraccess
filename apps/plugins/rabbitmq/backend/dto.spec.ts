import { BadRequestException, ValidationPipe, type Type } from '@nestjs/common';
import { UpdateRabbitmqServerSettingsDto } from './settings/dto';
import { RabbitmqPermissionDto, UpsertRabbitmqUserDto } from './users/dto';

// Without implicit conversion: the built bundle carries no property types, so the host's pipe converts nothing.
const pipe = new ValidationPipe({ whitelist: true, transform: true });
const check = (metatype: Type<object>, value: unknown) => pipe.transform(value, { type: 'body', metatype });

describe('RabbitMQ request bodies', () => {
  it.each<[string, Type<object>, unknown]>([
    ['tags as a string', UpsertRabbitmqUserDto, { tags: 'management' }],
    ['a numeric tag', UpsertRabbitmqUserDto, { tags: [1] }],
    ['a numeric password', UpsertRabbitmqUserDto, { password: 42 }],
    ['permissions as an object', UpsertRabbitmqUserDto, { permissions: { vhost: '/' } }],
    ['a permission that is no object', UpsertRabbitmqUserDto, { permissions: ['/'] }],
    ['an array as permission', UpsertRabbitmqUserDto, { permissions: [[]] }],
    ['a permission without vhost', UpsertRabbitmqUserDto, { permissions: [{ read: '.*' }] }],
    ['a blank vhost', UpsertRabbitmqUserDto, { permissions: [{ vhost: ' ' }] }],
    ['an overlong vhost', RabbitmqPermissionDto, { vhost: 'x'.repeat(256) }],
    ['a numeric permission field', UpsertRabbitmqUserDto, { permissions: [{ vhost: '/', read: 1 }] }],
    ['an absent permission body', RabbitmqPermissionDto, undefined],
    ['a numeric vhost', RabbitmqPermissionDto, { vhost: 1 }],
    ['a numeric configure', RabbitmqPermissionDto, { vhost: '/', configure: 1 }],
    ['a numeric write', RabbitmqPermissionDto, { vhost: '/', write: 1 }],
    ['a numeric read', RabbitmqPermissionDto, { vhost: '/', read: 1 }],
  ])('refuses %s', async (_name, metatype, value) => {
    await expect(check(metatype, value)).rejects.toThrow(BadRequestException);
  });

  it.each([0, 65536, 1.5, -1, NaN, '15672'])('refuses the management port %s', async (managementPort) => {
    await expect(check(UpdateRabbitmqServerSettingsDto, { managementPort })).rejects.toThrow(BadRequestException);
  });

  it.each<[string, Type<object>, unknown]>([
    ['an empty user body', UpsertRabbitmqUserDto, {}],
    ['an empty password', UpsertRabbitmqUserDto, { password: '', tags: [] }],
    ['the default management port', UpdateRabbitmqServerSettingsDto, { managementPort: null }],
    ['a management port', UpdateRabbitmqServerSettingsDto, { managementPort: 15672 }],
    ['empty permission patterns', RabbitmqPermissionDto, { vhost: '/', configure: '', write: '', read: '' }],
  ])('accepts %s', async (_name, metatype, value) => {
    await expect(check(metatype, value)).resolves.toEqual(value);
  });

  it('keeps a password exactly as typed', async () => {
    await expect(check(UpsertRabbitmqUserDto, { password: ' p ' })).resolves.toEqual({ password: ' p ' });
  });
});
