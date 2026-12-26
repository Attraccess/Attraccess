import { SAML } from '@node-saml/node-saml';
import { Logger } from '@nestjs/common';
import type { ModuleRef } from '@nestjs/core';
import type { SsoSamlConfigurationRecord } from '@attraccess/application-models';
import { EncryptionService } from '../../../../encryption/encryption.service';
import { selfSignedCertificate } from '../../../../test/self-signed-certificate.test-fixture';
import { SESSION_STORE } from '../../session-store/session-store';
import { registerSsosamlStrategyFixture } from './saml.strategy.ssosaml-strategy.test-fixture';
import { SSOSamlStrategy } from './saml.strategy';

/** The redirects node-saml really builds from the options of a provider with stored signing material. */
describe('signing of SAML requests', () => {
  const fixture = registerSsosamlStrategyFixture();
  const logger = { warn: jest.fn(), error: jest.fn() } as unknown as Logger;
  const moduleRef = {
    get: (token: unknown) =>
      token === SESSION_STORE
        ? { putEphemeralState: async () => true }
        : token === EncryptionService
          ? { decrypt: (stored: string) => stored }
          : undefined,
  } as unknown as ModuleRef;
  let material: Partial<SsoSamlConfigurationRecord>;

  beforeAll(async () => {
    const { cert, key } = await selfSignedCertificate('sp-request-signing');
    material = {
      certificate: cert,
      spSigningCertificate: cert,
      spSigningKeyEncrypted: key,
    };
  });

  const optionsFor = (change: Partial<SsoSamlConfigurationRecord>) => {
    const request = fixture.buildRequest(10, 'email').ssoSamlOptions;
    Object.assign(request.samlConfiguration, material, change);
    return request;
  };
  const signIn = async (change: Partial<SsoSamlConfigurationRecord>) => {
    const options = SSOSamlStrategy.buildPassportConfig(moduleRef, optionsFor(change), logger);
    const saml = new SAML(options as unknown as ConstructorParameters<typeof SAML>[0]);
    return new URL(await saml.getAuthorizeUrlAsync('relay', '', {})).searchParams;
  };

  it('sends sign-in requests unsigned while signing is off, even with a stored key', async () => {
    const query = await signIn({ signRequest: false, logoutURL: null });
    expect(query.has('SAMLRequest')).toBe(true);
    expect(query.has('Signature')).toBe(false);
  });

  it.each([
    ['signing is on', { signRequest: true, logoutURL: null }],
    ['a logout address is set', { signRequest: false, logoutURL: 'https://idp.example.com/logout' }],
  ])('signs sign-in requests when %s', async (_name, change) => {
    expect((await signIn(change)).get('Signature')).toBeTruthy();
  });

  it('keeps the key for logout messages while signing of sign-in requests is off', () => {
    const options = SSOSamlStrategy.buildProviderConfig(moduleRef, optionsFor({ signRequest: false }), logger);
    expect(options.privateKey).toBe(material.spSigningKeyEncrypted);
  });

  it.each(['', '   '])('checks the audience against the issuer when the stored one is blank (%j)', (audience) => {
    const options = SSOSamlStrategy.buildProviderConfig(moduleRef, optionsFor({ audience }), logger);
    expect(new SAML(options as unknown as ConstructorParameters<typeof SAML>[0]).options.audience).toBe(
      'https://sp.example.com',
    );
  });
});
