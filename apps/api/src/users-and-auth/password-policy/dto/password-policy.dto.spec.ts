import { BadRequestException, ValidationPipe } from '@nestjs/common';
import { PASSWORD_POLICY_FIELDS } from '@attraccess/application-models';
import { UpdatePasswordPolicyDto, UpsertPasswordPolicyOverrideDto } from './password-policy.dto';

/** The options of the application's global pipe (main.bootstrap.ts). */
const pipe = new ValidationPipe({
  whitelist: true,
  transform: true,
  transformOptions: { enableImplicitConversion: true },
});
const read = (metatype: new () => object, body: object) => pipe.transform(body, { type: 'body', metatype });

describe('password policy payloads', () => {
  it.each(PASSWORD_POLICY_FIELDS)('refuses null for the global rule %s', async (field) => {
    await expect(read(UpdatePasswordPolicyDto, { [field]: null })).rejects.toBeInstanceOf(BadRequestException);
  });

  it.each(PASSWORD_POLICY_FIELDS)(
    'accepts null for the override rule %s, which falls back to the global one',
    async (f) => {
      await expect(read(UpsertPasswordPolicyOverrideDto, { [f]: null })).resolves.toEqual({ [f]: null });
    },
  );

  it('takes a missing global rule as unchanged', async () => {
    await expect(read(UpdatePasswordPolicyDto, { minLength: 20 })).resolves.toEqual({ minLength: 20 });
  });

  it.each([UpdatePasswordPolicyDto, UpsertPasswordPolicyOverrideDto])(
    'drops a rule that no longer exists like any unknown field (%p)',
    async (metatype) => {
      await expect(read(metatype, { minLength: 20, rotationDays: 90 })).resolves.toEqual({ minLength: 20 });
    },
  );
});
