import { SAML } from '@node-saml/node-saml';
import type { Profile } from '@node-saml/passport-saml';
import { SSOProviderType } from '@attraccess/application-models';
import { createSamlTestIdp } from '../../../../test/saml-test-idp.test-fixture';
import {
  buildSamlModuleRef,
  registerSsosamlStrategyFixture,
  SAML_TEST_REQUEST_ID,
} from './saml.strategy.ssosaml-strategy.test-fixture';
import { SSOSamlStrategy } from './saml.strategy';

const AUDIENCE = 'https://sp.example.test';
const CALLBACK = 'https://app.example.test/api/auth/sso/SAML/30/callback';
const USER_ID = 44;
const PROVIDER_ID = 30;

const attribute = (name: string, values: string) => `<saml:Attribute Name="${name}">${values}</saml:Attribute>`;
const value = (text: string) => `<saml:AttributeValue>${text}</saml:AttributeValue>`;
const NIL = '<saml:AttributeValue xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance" xsi:nil="true"/>';

/** Role sync from signed responses that node-saml itself verified and parsed. */
describe('SAML role attributes of a signed response', () => {
  const fixture = registerSsosamlStrategyFixture();
  let idp: Awaited<ReturnType<typeof createSamlTestIdp>>;

  beforeAll(async () => {
    idp = await createSamlTestIdp();
  });

  async function signIn(attributes: string, roleAttributeKeys: string[] | null = null) {
    const syncSsoRoles = jest.fn().mockResolvedValue(undefined);
    const strategy = new SSOSamlStrategy(
      buildSamlModuleRef({
        users: { findOne: jest.fn().mockResolvedValue({ id: USER_ID }), updateOne: jest.fn() },
        auth: { findUserIdBySSO: jest.fn().mockResolvedValue(USER_ID), addAuthenticationDetails: jest.fn() },
        rbac: { syncSsoRoles },
      }),
    );
    const saml = new SAML({
      callbackUrl: CALLBACK,
      issuer: AUDIENCE,
      audience: AUDIENCE,
      idpCert: idp.cert,
      wantAssertionsSigned: true,
      wantAuthnResponseSigned: false,
    });
    const { profile } = await saml.validatePostResponseAsync({
      SAMLResponse: idp.respond({
        audience: AUDIENCE,
        recipient: CALLBACK,
        nameID: 'person',
        email: 'person@example.test',
        inResponseTo: SAML_TEST_REQUEST_ID,
        attributes,
        sign: 'Assertion',
      }),
    });
    const request = fixture.buildRequest(PROVIDER_ID, 'email');
    Object.assign(request.ssoSamlOptions.samlConfiguration, {
      roleMappings: { 'user-manager': ['admins'] },
      roleAttributeKeys,
    });
    await strategy.validate(request, profile as Profile);
    return syncSsoRoles;
  }

  it('gives the mapped role for a sent value', async () => {
    const sync = await signIn(attribute('groups', value('admins')));
    expect(sync).toHaveBeenCalledWith(
      USER_ID,
      [expect.objectContaining({ roleKey: 'user-manager' })],
      SSOProviderType.SAML,
      PROVIDER_ID,
    );
  });

  it.each([
    ['an empty value', '<saml:AttributeValue/>'],
    ['a value of no characters', value('')],
    ['a nil value', NIL],
    ['several empty values', '<saml:AttributeValue/><saml:AttributeValue/>'],
    ['no value element at all', ''],
  ])('takes away the roles of this provider when the role attribute is sent with %s', async (_name, values) => {
    for (const [name, keys] of [
      ['groups', null],
      ['Team-Roles', ['team-roles']],
    ] as const) {
      const sync = await signIn(attribute(name, values), keys && [...keys]);
      expect(sync).toHaveBeenCalledTimes(1);
      expect(sync).toHaveBeenCalledWith(USER_ID, [], SSOProviderType.SAML, PROVIDER_ID);
    }
  });

  it.each([
    ['no role attribute', '', null],
    ['only other attributes without a value', attribute('department', ''), null],
    ['only a default attribute while other keys are configured', attribute('groups', ''), ['team-roles']],
    ['only an empty default attribute while other keys are configured', attribute('groups', NIL), ['team-roles']],
  ])('changes nothing when the response carries %s', async (_name, attributes, keys) => {
    expect(await signIn(attributes, keys)).not.toHaveBeenCalled();
  });

  it('does not take unset fields of the profile itself for a sent attribute', async () => {
    // node-saml always sets nameQualifier next to the NameID format, here without a value.
    expect(await signIn('', ['nameQualifier'])).not.toHaveBeenCalled();
  });

  it.each([
    ['between empty ones', '<saml:AttributeValue/>', value('admins'), '<saml:AttributeValue/>'],
    ['between other values', value('guests'), value('admins'), value('visitors')],
  ])('reads a value %s when the same role attribute is sent several times', async (_name, ...sent) => {
    const sync = await signIn(sent.map((values) => attribute('groups', values)).join(''));
    expect(sync).toHaveBeenCalledWith(
      USER_ID,
      [expect.objectContaining({ roleKey: 'user-manager' })],
      SSOProviderType.SAML,
      PROVIDER_ID,
    );
  });

  it('does not take the text next to child elements for a role name', async () => {
    const sync = await signIn(attribute('groups', value('admins<Scope xmlns="urn:test">other</Scope>')));
    expect(sync).toHaveBeenCalledWith(USER_ID, [], SSOProviderType.SAML, PROVIDER_ID);
  });

  it('reads the values of one role attribute next to another without any', async () => {
    const sync = await signIn(attribute('roles', '') + attribute('groups', value('admins')));
    expect(sync).toHaveBeenCalledWith(
      USER_ID,
      [expect.objectContaining({ roleKey: 'user-manager' })],
      SSOProviderType.SAML,
      PROVIDER_ID,
    );
  });
});
