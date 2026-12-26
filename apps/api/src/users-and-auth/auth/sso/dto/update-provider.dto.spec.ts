import { BadRequestException, ValidationPipe } from '@nestjs/common';
import { CreateSSOProviderDto } from './create-provider.dto';
import { UpdateSAMLConfigurationDto, UpdateSSOProviderDto } from './update-provider.dto';

/** The options of the application's global pipe (main.bootstrap.ts). */
const pipe = new ValidationPipe({
  whitelist: true,
  transform: true,
  transformOptions: { enableImplicitConversion: true },
});
const update = (body: object) => pipe.transform(body, { type: 'body', metatype: UpdateSSOProviderDto });
const EMPTY_PEM = '-----BEGIN CERTIFICATE-----\n\n-----END CERTIFICATE-----';

const REQUIRED_OIDC = ['issuer', 'authorizationURL', 'tokenURL', 'userInfoURL', 'clientId'];
const REQUIRED_SAML = ['entryPoint', 'issuer', 'certificate'];
const SAML_SWITCHES = ['signRequest', 'wantAssertionsSigned', 'wantAuthnResponseSigned', 'forceAuthn'];

describe('SSO provider update payload', () => {
  it.each([
    ...[
      ...REQUIRED_OIDC.map((field) => ['oidcConfiguration', field]),
      ...REQUIRED_SAML.map((f) => ['samlConfiguration', f]),
    ],
  ])('refuses to empty the required field %s.%s', async (configuration, field) => {
    for (const blank of [null, '', '  \n'])
      await expect(update({ [configuration]: { [field]: blank } })).rejects.toBeInstanceOf(BadRequestException);
    await expect(update({ [configuration]: { [field]: 'value' } })).resolves.toMatchObject({
      [configuration]: { [field]: 'value' },
    });
  });

  it.each([null, '', '   '])('refuses a blank provider name (%j)', async (name) => {
    await expect(update({ name })).rejects.toBeInstanceOf(BadRequestException);
  });

  it.each(SAML_SWITCHES)('refuses null for the switch %s', async (field) => {
    await expect(update({ samlConfiguration: { [field]: null } })).rejects.toBeInstanceOf(BadRequestException);
    await expect(update({ samlConfiguration: { [field]: false } })).resolves.toBeDefined();
  });

  it('refuses an identity provider certificate of only PEM markers, on update and on create', async () => {
    await expect(update({ samlConfiguration: { certificate: EMPTY_PEM } })).rejects.toBeInstanceOf(BadRequestException);
    const create = (certificate: unknown) =>
      pipe.transform(
        {
          name: 'SAML',
          type: 'SAML',
          samlConfiguration: { entryPoint: 'https://idp.test', issuer: 'app', certificate },
        },
        { type: 'body', metatype: CreateSSOProviderDto },
      );
    await expect(create('MIIC')).resolves.toBeDefined();
    for (const blank of [undefined, null, '', ' ', EMPTY_PEM])
      await expect(create(blank)).rejects.toBeInstanceOf(BadRequestException);
  });

  it.each([
    ['OIDC', 'oidcConfiguration', [...REQUIRED_OIDC, 'clientSecret']],
    ['SAML', 'samlConfiguration', REQUIRED_SAML],
  ])('refuses blank required fields when a %s provider is created', async (type, configuration, fields) => {
    const create = (name: string, changes: object = {}) =>
      pipe.transform(
        { name, type, [configuration]: { ...Object.fromEntries(fields.map((field) => [field, 'value'])), ...changes } },
        { type: 'body', metatype: CreateSSOProviderDto },
      );
    await expect(create('Provider')).resolves.toBeDefined();
    await expect(create('  ')).rejects.toBeInstanceOf(BadRequestException);
    for (const field of fields)
      await expect(create('Provider', { [field]: '  ' })).rejects.toBeInstanceOf(BadRequestException);
  });

  it('takes missing fields as unchanged and a blank client secret as "keep"', async () => {
    await expect(update({ oidcConfiguration: { clientSecret: '' }, samlConfiguration: {} })).resolves.toEqual({
      oidcConfiguration: { clientSecret: '' },
      samlConfiguration: {},
    });
  });

  it('lets the audience and the Service Provider certificate be cleared with null', async () => {
    const samlConfiguration = { audience: null, spSigningCertificate: null };
    await expect(update({ samlConfiguration })).resolves.toEqual({ samlConfiguration });
  });

  it('neither describes nor accepts a callback address', async () => {
    const described = Reflect.getMetadata('swagger/apiModelPropertiesArray', UpdateSAMLConfigurationDto.prototype);
    expect(described).toContain(':entryPoint');
    expect(described).not.toContain(':callbackUrl');
    await expect(update({ samlConfiguration: { callbackUrl: 'https://app.test' } })).resolves.toEqual({
      samlConfiguration: {},
    });
  });
});
