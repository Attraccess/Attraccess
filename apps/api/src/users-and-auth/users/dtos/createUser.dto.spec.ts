import { plainToInstance } from 'class-transformer';
import { validate } from 'class-validator';
import { AuthenticationType } from '@attraccess/application-models';
import { CreateUserDto } from './createUser.dto';

describe('CreateUserDto locale', () => {
  const errorsOf = async (locale: unknown) => {
    const dto = plainToInstance(CreateUserDto, {
      username: 'ada',
      email: 'ada@example.com',
      password: 'secret',
      strategy: AuthenticationType.LOCAL_PASSWORD,
      ...(locale === undefined ? {} : { locale }),
    });
    return (await validate(dto)).map((error) => error.property);
  };

  it.each(['en', 'de', undefined])('accepts %j', async (locale) => {
    expect(await errorsOf(locale)).toEqual([]);
  });

  it.each(['fr', 'de-DE', '', 5])('refuses %j', async (locale) => {
    expect(await errorsOf(locale)).toEqual(['locale']);
  });
});
