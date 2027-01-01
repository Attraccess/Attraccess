import { act, cleanup, fireEvent, render, renderHook, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { SsoProviderType } from '@attraccess/react-query-client';
import { SAMLConfigForm } from './form/SAMLConfigForm';
import { SetupInstructionsSection } from './form/SetupInstructionsSection';
import { useSSOProviderSetupUrls } from './useSSOProviderSetupUrls';
import { useSSOProviderForm } from './useSSOProviderForm';

const state = vi.hoisted(() => ({
  provider: undefined as unknown,
  create: vi.fn(),
  update: vi.fn(),
  updated: undefined as undefined | ((saved: unknown, variables: unknown) => void),
  navigate: vi.fn(),
  success: vi.fn(),
  error: vi.fn(),
  invalidate: vi.fn(),
  setQueryData: vi.fn(),
  t: (key: string) => key,
}));
vi.mock('react-router-dom', () => ({ useNavigate: () => state.navigate }));
vi.mock('@tanstack/react-query', () => ({
  useQueryClient: () => ({ invalidateQueries: state.invalidate, setQueryData: state.setQueryData }),
}));
vi.mock('../../../components/toastProvider', () => ({
  useToastMessage: () => ({ success: state.success, error: state.error, licenseRefusal: () => false }),
}));
vi.mock('../../../components/licenseRefusal/useModuleLicense', () => ({
  useModuleLicense: () => ({ status: 'licensed', refusal: null }),
}));
vi.mock('@attraccess/plugins-frontend-ui', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@attraccess/plugins-frontend-ui')>()),
  ...(await (() => ({ useTranslations: () => ({ t: state.t }) }))()),
}));
vi.mock('@attraccess/react-query-client', async (original) => ({
  ...(await original<typeof import('@attraccess/react-query-client')>()),
  useCreateOneSsoProvider: () => ({ mutateAsync: state.create, isPending: false }),
  useUpdateOneSsoProvider: (_key: unknown, options: { onSuccess: (saved: unknown, variables: unknown) => void }) => {
    state.updated = options.onSuccess;
    return { mutateAsync: state.update, isPending: false };
  },
  useGetOneSsoProviderById: () => ({ data: state.provider, isLoading: false }),
  useGetSsoLogoutUrls: ({ path: { providerId } }: { path: { providerId: number } }) => ({
    data: providerId
      ? {
          postLogoutUrl: `https://api.example/api/auth/sso/OIDC/${providerId}/post-logout`,
          backchannelLogoutUrl: `https://api.example/api/auth/sso/OIDC/${providerId}/backchannel-logout`,
          frontchannelLogoutUrl: `https://api.example/api/auth/sso/OIDC/${providerId}/frontchannel-logout`,
          samlSloUrl: `https://api.example/api/auth/sso/SAML/${providerId}/slo`,
        }
      : undefined,
  }),
  useListRoles: () => ({ data: [], isLoading: false }),
}));
afterEach(cleanup);
beforeEach(() => {
  vi.clearAllMocks();
  state.provider = undefined;
});

/** The required settings every stored provider has. */
const requiredOidc = {
  issuer: 'https://idp.example',
  authorizationURL: 'https://idp.example/auth',
  tokenURL: 'https://idp.example/token',
  userInfoURL: 'https://idp.example/userinfo',
  clientId: 'client',
};
const requiredSaml = { entryPoint: 'https://idp.example/sso', issuer: 'urn:test', certificate: 'idp-cert' };
const storedProvider = (type: SsoProviderType, configuration: object = {}) => ({
  id: 7,
  name: 'Organization',
  type,
  ...(type === SsoProviderType.OIDC
    ? { oidcConfiguration: { ...requiredOidc, ...configuration } }
    : { samlConfiguration: { ...requiredSaml, ...configuration } }),
});

describe('SSO provider form', () => {
  it('loads OIDC claim lists and role mappings without losing provider configuration', () => {
    state.provider = {
      id: 7,
      name: 'Organization',
      type: SsoProviderType.OIDC,
      oidcConfiguration: {
        issuer: 'https://idp.example',
        endSessionURL: 'https://idp.example/logout',
        jwksURL: 'https://idp.example/jwks',
        signingAlgorithms: ['ES256'],
        authorizationURL: 'https://idp.example/auth',
        tokenURL: 'https://idp.example/token',
        userInfoURL: 'https://idp.example/userinfo',
        clientId: 'app',
        clientSecret: 'existing',
        scopes: ['openid', 'email'],
        usernameClaimPaths: ['preferred_username'],
        emailClaimPaths: ['email'],
        roleMappings: { member: ['reader'] },
        permissionSyncTtlMinutes: 45,
      },
    };
    const { result } = renderHook(() => useSSOProviderForm(7));
    expect(result.current.formValues).toMatchObject({
      name: 'Organization',
      type: SsoProviderType.OIDC,
      oidcConfiguration: {
        clientId: 'app',
        // The API never returns the stored client secret, so the editable input starts empty.
        clientSecret: '',
        endSessionURL: 'https://idp.example/logout',
        jwksURL: 'https://idp.example/jwks',
        signingAlgorithms: ['ES256'],
        permissionSyncTtlMinutes: 45,
      },
    });
    expect(result.current.scopes).toEqual(['openid', 'email']);
    expect(result.current.formValues.oidcConfiguration?.signingAlgorithms).toEqual(['ES256']);
    expect(result.current.usernameClaimPaths).toEqual(['preferred_username']);
    expect(result.current.emailClaimPaths).toEqual(['email']);
    expect(result.current.samlRoleMappingEntries).toEqual([]);
  });
  it('loads SAML settings while keeping stored secrets out of editable inputs', () => {
    state.provider = {
      id: 8,
      name: 'SAML',
      type: SsoProviderType.SAML,
      samlConfiguration: {
        entryPoint: 'https://idp.example/sso',
        issuer: 'urn:test',
        idpIssuer: 'urn:idp',
        logoutURL: 'https://idp.example/logout',
        certificate: 'idp-cert',
        signRequest: true,
        spSigningCertificate: 'stored-cert',
        spSigningKeyEncryptionKeyId: 'key-id',
        provisioningSecret: 'stored-secret',
        emailAttributeKeys: ['mail', 'email'],
        roleMappings: { member: ['reader'] },
      },
    };
    const { result } = renderHook(() => useSSOProviderForm(8));
    expect(result.current.formValues.samlConfiguration).toMatchObject({
      entryPoint: 'https://idp.example/sso',
      idpIssuer: 'urn:idp',
      logoutURL: 'https://idp.example/logout',
      signRequest: true,
      spSigningCertificate: 'stored-cert',
      spSigningPrivateKey: '',
      provisioningSecret: '',
      wantAuthnResponseSigned: true,
    });
    expect(result.current.emailAttributeKeys).toEqual(['mail', 'email']);
    expect(result.current.oidcRoleMappingEntries).toEqual([]);
    expect(result.current.isSaveDisabled).toBe(false);
  });
  it('creates an OIDC provider with list entries and preserved discovery credentials', async () => {
    const { result } = renderHook(() => useSSOProviderForm());
    act(() => {
      result.current.setFormValues((values) => ({ ...values, name: 'Organization' }));
      result.current.setOidc('clientId', 'client');
      result.current.setOidc('clientSecret', 'secret');
      result.current.setScopes(['openid', 'email']);
      result.current.setOidc('signingAlgorithms', ['ES256', 'PS256']);
    });
    act(() =>
      result.current.onAutoDiscovery({
        issuer: 'https://idp.example',
        end_session_endpoint: 'https://idp.example/logout',
        jwks_uri: 'https://idp.example/jwks',
        authorization_endpoint: 'https://idp.example/auth',
        token_endpoint: 'https://idp.example/token',
        userinfo_endpoint: 'https://idp.example/info',
      }),
    );
    expect(result.current.formValues.oidcConfiguration?.signingAlgorithms).toEqual(['ES256', 'PS256']);
    await act(() => result.current.handleSubmit());
    expect(state.create).toHaveBeenCalledWith({
      body: expect.objectContaining({
        type: SsoProviderType.OIDC,
        oidcConfiguration: expect.objectContaining({
          clientId: 'client',
          clientSecret: 'secret',
          scopes: ['openid', 'email'],
          endSessionURL: 'https://idp.example/logout',
          jwksURL: 'https://idp.example/jwks',
          signingAlgorithms: ['ES256', 'PS256'],
          issuer: 'https://idp.example',
        }),
      }),
    });
    expect(state.navigate).toHaveBeenCalledWith('/settings/sso');
    expect(state.success).toHaveBeenCalled();
  });
  it('clears removed SAML role mappings without overwriting unchanged secrets', async () => {
    state.provider = {
      id: 8,
      name: 'SAML',
      type: SsoProviderType.SAML,
      samlConfiguration: {
        ...requiredSaml,
        roleMappings: { member: ['reader'] },
      },
    };
    const { result } = renderHook(() => useSSOProviderForm(8));
    act(() => {
      result.current.setSamlRoleMappingEntries([]);
      result.current.setEmailAttributeKeys(['mail', 'email']);
    });
    await act(() => result.current.handleSubmit());
    const payload = state.update.mock.calls[0][0];
    expect(payload.path.id).toBe(8);
    expect(payload.body.samlConfiguration).toMatchObject({
      roleMappings: {},
      emailAttributeKeys: ['mail', 'email'],
    });
    expect(payload.body.samlConfiguration).not.toHaveProperty('provisioningSecret');
    expect(payload.body.samlConfiguration).not.toHaveProperty('spSigningPrivateKey');
    expect(payload.body).not.toHaveProperty('oidcConfiguration');
  });
  it('sends role attribute keys, clears stored ones when emptied, and omits them when never set', async () => {
    const saml = requiredSaml;
    state.provider = {
      id: 8,
      name: 'SAML',
      type: SsoProviderType.SAML,
      samlConfiguration: { ...saml, roleAttributeKeys: ['custom-roles'] },
    };
    const { result, unmount } = renderHook(() => useSSOProviderForm(8));
    expect(result.current.roleAttributeKeys).toEqual(['custom-roles']);
    act(() => result.current.setRoleAttributeKeys(['custom-roles', 'other']));
    await act(() => result.current.handleSubmit());
    expect(state.update.mock.calls[0][0].body.samlConfiguration.roleAttributeKeys).toEqual(['custom-roles', 'other']);
    act(() => result.current.setRoleAttributeKeys([]));
    await act(() => result.current.handleSubmit());
    expect(state.update.mock.calls[1][0].body.samlConfiguration.roleAttributeKeys).toBeNull();
    unmount();

    state.provider = { id: 8, name: 'SAML', type: SsoProviderType.SAML, samlConfiguration: saml };
    const untouched = renderHook(() => useSSOProviderForm(8));
    await act(() => untouched.result.current.handleSubmit());
    expect(state.update.mock.calls[2][0].body.samlConfiguration).not.toHaveProperty('roleAttributeKeys');
  });
  it('sends role claim paths, clears stored ones when emptied, and omits them when never set', async () => {
    const oidc = requiredOidc;
    state.provider = {
      id: 7,
      name: 'OIDC',
      type: SsoProviderType.OIDC,
      oidcConfiguration: { ...oidc, roleClaimPaths: ['custom.roles'] },
    };
    const { result, unmount } = renderHook(() => useSSOProviderForm(7));
    expect(result.current.roleClaimPaths).toEqual(['custom.roles']);
    act(() => result.current.setRoleClaimPaths(['custom.roles', 'groups']));
    await act(() => result.current.handleSubmit());
    expect(state.update.mock.calls[0][0].body.oidcConfiguration.roleClaimPaths).toEqual(['custom.roles', 'groups']);
    act(() => result.current.setRoleClaimPaths([]));
    await act(() => result.current.handleSubmit());
    expect(state.update.mock.calls[1][0].body.oidcConfiguration.roleClaimPaths).toBeNull();
    unmount();

    state.provider = { id: 7, name: 'OIDC', type: SsoProviderType.OIDC, oidcConfiguration: oidc };
    const untouched = renderHook(() => useSSOProviderForm(7));
    await act(() => untouched.result.current.handleSubmit());
    expect(state.update.mock.calls[2][0].body.oidcConfiguration).not.toHaveProperty('roleClaimPaths');
  });
  it('keeps stored list entries in order and sends null for every emptied list', async () => {
    state.provider = {
      id: 7,
      name: 'OIDC',
      type: SsoProviderType.OIDC,
      oidcConfiguration: {
        ...requiredOidc,
        scopes: ['profile', 'openid', 'email'],
        usernameClaimPaths: ['sub', 'preferred_username'],
        emailClaimPaths: ['upn', 'email'],
        roleClaimPaths: ['groups', 'roles'],
      },
    };
    const { result } = renderHook(() => useSSOProviderForm(7));
    expect(result.current.scopes).toEqual(['profile', 'openid', 'email']);
    expect(result.current.usernameClaimPaths).toEqual(['sub', 'preferred_username']);
    await act(() => result.current.handleSubmit());
    expect(state.update.mock.calls[0][0].body.oidcConfiguration).toMatchObject({
      scopes: ['profile', 'openid', 'email'],
      usernameClaimPaths: ['sub', 'preferred_username'],
      emailClaimPaths: ['upn', 'email'],
      roleClaimPaths: ['groups', 'roles'],
    });
    act(() => {
      result.current.setScopes([]);
      result.current.setUsernameClaimPaths([]);
      result.current.setEmailClaimPaths([]);
      result.current.setRoleClaimPaths([]);
    });
    await act(() => result.current.handleSubmit());
    expect(state.update.mock.calls[1][0].body.oidcConfiguration).toMatchObject({
      scopes: null,
      usernameClaimPaths: null,
      emailClaimPaths: null,
      roleClaimPaths: null,
    });
  });
  it('clears a stored SAML email key list and omits lists that were never stored', async () => {
    const saml = requiredSaml;
    state.provider = {
      id: 8,
      name: 'SAML',
      type: SsoProviderType.SAML,
      samlConfiguration: { ...saml, emailAttributeKeys: ['mail'] },
    };
    const { result } = renderHook(() => useSSOProviderForm(8));
    act(() => result.current.setEmailAttributeKeys([]));
    await act(() => result.current.handleSubmit());
    const body = state.update.mock.calls[0][0].body.samlConfiguration;
    expect(body.emailAttributeKeys).toBeNull();
    expect(body).not.toHaveProperty('roleAttributeKeys');
  });
  it('shows the server message when a save is rejected', async () => {
    state.provider = {
      id: 7,
      name: 'OIDC',
      type: SsoProviderType.OIDC,
      oidcConfiguration: requiredOidc,
    };
    const rejection = Object.assign(new Error('Forbidden'), {
      body: { message: 'Configuring SSO role claim paths requires users.roles.manage' },
    });
    state.update.mockRejectedValueOnce(rejection);
    const { result } = renderHook(() => useSSOProviderForm(7));
    act(() => result.current.setRoleClaimPaths(['custom.roles']));
    await act(() => result.current.handleSubmit());
    expect(state.error).toHaveBeenCalledWith(
      expect.objectContaining({ description: 'Configuring SSO role claim paths requires users.roles.manage' }),
    );
    expect(state.navigate).not.toHaveBeenCalled();
  });
  it('blocks signing-enabled saves without a complete certificate and key', async () => {
    const { result } = renderHook(() => useSSOProviderForm());
    act(() => result.current.handleSelectChange(SsoProviderType.SAML));
    act(() => result.current.handleSamlToggleChange('signRequest', true));
    expect(result.current.isSaveDisabled).toBe(true);
    await act(() => result.current.handleSubmit());
    expect(state.create).not.toHaveBeenCalled();
    expect(state.error).toHaveBeenCalledWith({ title: 'errorGeneric', description: 'signingMaterialsMissing' });
  });
  it('saves cleared optional OIDC logout endpoints and defaults empty algorithms', async () => {
    state.provider = storedProvider(SsoProviderType.OIDC);
    const { result } = renderHook(() => useSSOProviderForm(7));
    act(() => {
      result.current.setOidc('endSessionURL', '  ');
      result.current.setOidc('jwksURL', '');
      result.current.setOidc('signingAlgorithms', []);
    });
    await act(() => result.current.handleSubmit());
    expect(state.update.mock.calls[0][0].body.oidcConfiguration).toMatchObject({
      endSessionURL: null,
      jwksURL: null,
      signingAlgorithms: ['RS256'],
    });
  });
  it('saves the permission re-sync interval and sends null to inherit the global default', async () => {
    state.provider = storedProvider(SsoProviderType.OIDC);
    const { result } = renderHook(() => useSSOProviderForm(7));
    act(() => result.current.setOidc('permissionSyncTtlMinutes', 0));
    await act(() => result.current.handleSubmit());
    expect(state.update.mock.calls[0][0].body.oidcConfiguration).toMatchObject({ permissionSyncTtlMinutes: 0 });

    act(() => result.current.setOidc('permissionSyncTtlMinutes', null));
    await act(() => result.current.handleSubmit());
    expect(state.update.mock.calls[1][0].body.oidcConfiguration).toMatchObject({
      permissionSyncTtlMinutes: null,
    });
  });

  it('requires signing material for SAML logout even when login signing is disabled', async () => {
    const { result } = renderHook(() => useSSOProviderForm());
    act(() => {
      result.current.handleSelectChange(SsoProviderType.SAML);
      result.current.setSaml('logoutURL', 'https://idp.example/logout');
    });
    expect(result.current.formValues.samlConfiguration?.signRequest).toBe(false);
    expect(result.current.isSaveDisabled).toBe(true);
    await act(() => result.current.handleSubmit());
    expect(state.create).not.toHaveBeenCalled();
    expect(state.error).toHaveBeenCalledWith({ title: 'errorGeneric', description: 'signingMaterialsMissing' });
  });
  it('keeps stored SAML logout signing keys when editing blank private-key input', async () => {
    state.provider = {
      id: 8,
      name: 'SAML',
      type: SsoProviderType.SAML,
      samlConfiguration: {
        ...requiredSaml,
        idpIssuer: 'urn:idp',
        logoutURL: 'https://idp.example/logout',
        signRequest: false,
        spSigningCertificate: 'stored-cert',
        spSigningKeyEncryptionKeyId: 'key-id',
      },
    };
    const { result } = renderHook(() => useSSOProviderForm(8));
    expect(result.current.isSaveDisabled).toBe(false);
    await act(() => result.current.handleSubmit());
    expect(state.update.mock.calls[0][0].body.samlConfiguration).toMatchObject({
      idpIssuer: 'urn:idp',
      logoutURL: 'https://idp.example/logout',
      signRequest: false,
    });
    expect(state.update.mock.calls[0][0].body.samlConfiguration).not.toHaveProperty('spSigningPrivateKey');
  });
  it('keeps the form open when saving fails', async () => {
    state.create.mockRejectedValueOnce(new Error('provider conflict'));
    const { result } = renderHook(() => useSSOProviderForm());
    act(() =>
      result.current.setFormValues((values) => ({
        ...values,
        name: 'Organization',
        oidcConfiguration: { ...requiredOidc, clientSecret: 'secret' },
      })),
    );
    await act(() => result.current.handleSubmit());
    expect(state.error).toHaveBeenCalledWith({ title: 'errorGeneric', description: 'provider conflict' });
    expect(state.navigate).not.toHaveBeenCalled();
  });
});

describe('emptied fields of a stored provider', () => {
  it.each([
    [SsoProviderType.OIDC, 'issuer'],
    [SsoProviderType.OIDC, 'authorizationURL'],
    [SsoProviderType.OIDC, 'tokenURL'],
    [SsoProviderType.OIDC, 'userInfoURL'],
    [SsoProviderType.OIDC, 'clientId'],
    [SsoProviderType.SAML, 'entryPoint'],
    [SsoProviderType.SAML, 'issuer'],
    [SsoProviderType.SAML, 'certificate'],
  ] as const)('names the missing %s %s and does not save', async (type, field) => {
    state.provider = storedProvider(type);
    const { result } = renderHook(() => useSSOProviderForm(7));
    act(() =>
      type === SsoProviderType.OIDC
        ? result.current.setOidc(field as 'issuer', ' ')
        : result.current.setSaml(field as 'issuer', ' '),
    );
    await act(() => result.current.handleSubmit());
    expect(state.update).not.toHaveBeenCalled();
    expect(state.success).not.toHaveBeenCalled();
    expect(state.navigate).not.toHaveBeenCalled();
    expect(state.error).toHaveBeenCalledWith({ title: 'fillAllFields', description: field });
  });

  it('names every missing field at once, the client secret only for a new provider', async () => {
    const { result } = renderHook(() => useSSOProviderForm());
    await act(() => result.current.handleSubmit());
    expect(state.create).not.toHaveBeenCalled();
    expect(state.error).toHaveBeenCalledWith({
      title: 'fillAllFields',
      description: 'name, issuer, authorizationURL, tokenURL, userInfoURL, clientId, clientSecret',
    });
  });

  it('treats a certificate of markers only as missing and asks for the entity ID with a logout URL', async () => {
    state.provider = storedProvider(SsoProviderType.SAML, {
      logoutURL: 'https://idp.example/slo',
      spSigningCertificate: 'cert',
      spSigningKeyEncryptionKeyId: 'key-id',
    });
    const { result } = renderHook(() => useSSOProviderForm(7));
    act(() => result.current.setSaml('certificate', '-----BEGIN CERTIFICATE-----\n-----END CERTIFICATE-----'));
    await act(() => result.current.handleSubmit());
    expect(state.error).toHaveBeenCalledWith({ title: 'fillAllFields', description: 'idpIssuer, certificate' });
  });

  it('clears the audience and the signing certificate, and keeps untouched secrets', async () => {
    state.provider = storedProvider(SsoProviderType.SAML, {
      audience: 'members',
      spSigningCertificate: 'cert',
      spSigningKeyEncryptionKeyId: 'key-id',
    });
    const { result } = renderHook(() => useSSOProviderForm(7));
    act(() => {
      result.current.setSaml('audience', '');
      result.current.setSaml('spSigningCertificate', '');
    });
    expect(result.current.isSaveDisabled).toBe(false);
    await act(() => result.current.handleSubmit());
    const body = state.update.mock.calls[0][0].body.samlConfiguration;
    expect(body).toMatchObject({ audience: null, spSigningCertificate: null });
    expect(body).not.toHaveProperty('spSigningPrivateKey');
    expect(body).not.toHaveProperty('provisioningSecret');
  });

  it.each([{ signRequest: true }, { logoutURL: 'https://idp.example/slo', idpIssuer: 'urn:idp' }])(
    'cannot be saved without the signing certificate while %j needs it',
    (needsSigning) => {
      state.provider = storedProvider(SsoProviderType.SAML, {
        ...needsSigning,
        spSigningCertificate: 'cert',
        spSigningKeyEncryptionKeyId: 'key-id',
      });
      const { result } = renderHook(() => useSSOProviderForm(7));
      expect(result.current.isSaveDisabled).toBe(false);
      act(() => result.current.setSaml('spSigningCertificate', ''));
      expect(result.current.isSaveDisabled).toBe(true);
    },
  );
});

it('shows request signing as on and locked while a logout URL is entered, and keeps the stored choice', async () => {
  state.provider = {
    ...storedProvider(SsoProviderType.SAML, {
      idpIssuer: 'urn:idp',
      signRequest: false,
      spSigningCertificate: 'cert',
      spSigningKeyEncryptionKeyId: 'key-id',
    }),
    id: 8,
  };
  render(<SamlEditor />);
  const signRequest = () => screen.getByRole('switch', { name: 'signRequest' });
  expect(signRequest()).not.toBeChecked();
  expect(signRequest()).toBeEnabled();
  expect(screen.queryByText('signRequestImplied')).toBeNull();

  fireEvent.change(screen.getByLabelText('logoutURL'), { target: { value: 'https://idp.example/slo' } });
  expect(signRequest()).toBeChecked();
  expect(signRequest()).toBeDisabled();
  expect(screen.getByText('signRequestImplied')).toBeInTheDocument();
  fireEvent.click(screen.getByRole('button', { name: 'Save fixture' }));
  await waitFor(() => expect(state.update).toHaveBeenCalledOnce());
  expect(state.update.mock.calls[0][0].body.samlConfiguration.signRequest).toBe(false);

  fireEvent.change(screen.getByLabelText('logoutURL'), { target: { value: '' } });
  expect(signRequest()).not.toBeChecked();
  expect(signRequest()).toBeEnabled();
});

describe('SSO provider form while the provider is loaded again', () => {
  const oidc = (change: object = {}) => ({
    id: 7,
    name: 'Organization',
    type: SsoProviderType.OIDC,
    oidcConfiguration: {
      issuer: 'https://idp.example',
      clientId: 'app',
      tokenURL: 'https://idp.example/token',
      scopes: ['openid'],
      usernameClaimPaths: ['sub'],
      emailClaimPaths: ['email'],
      roleClaimPaths: ['roles'],
      roleMappings: { member: ['reader'] },
      ...change,
    },
  });
  const saml = (change: object = {}) => ({
    id: 8,
    name: 'SAML',
    type: SsoProviderType.SAML,
    samlConfiguration: {
      entryPoint: 'https://idp.example/sso',
      issuer: 'urn:test',
      audience: 'members',
      emailAttributeKeys: ['mail'],
      roleAttributeKeys: ['roles'],
      roleMappings: { member: ['reader'] },
      ...change,
    },
  });

  it('keeps OIDC edits, lists and role mappings, and updates what was not edited', () => {
    state.provider = oidc();
    const { result, rerender } = renderHook(() => useSSOProviderForm(7));
    const mappings = [{ roleKey: 'admin', ssoRole: 'boss' }];
    act(() => {
      result.current.setOidc('clientId', 'typed');
      result.current.setOidc('clientSecret', 'typed-secret');
      result.current.setScopes(['openid', 'typed']);
      result.current.setUsernameClaimPaths([]);
      result.current.setOidcRoleMappingEntries(mappings);
    });
    state.provider = {
      ...oidc({
        clientId: 'other',
        tokenURL: 'https://new.example/token',
        scopes: ['profile'],
        usernameClaimPaths: ['upn'],
        emailClaimPaths: ['mail'],
        roleMappings: {},
      }),
      name: 'Renamed',
    };
    rerender();
    expect(result.current.formValues).toMatchObject({
      name: 'Renamed',
      oidcConfiguration: { clientId: 'typed', clientSecret: 'typed-secret', tokenURL: 'https://new.example/token' },
    });
    expect(result.current.scopes).toEqual(['openid', 'typed']);
    expect(result.current.usernameClaimPaths).toEqual([]);
    expect(result.current.emailClaimPaths).toEqual(['mail']);
    expect(result.current.oidcRoleMappingEntries).toEqual(mappings);
  });

  it('keeps SAML edits, lists and role mappings, and updates what was not edited', () => {
    state.provider = saml();
    const { result, rerender } = renderHook(() => useSSOProviderForm(8));
    const mappings = [{ roleKey: 'member', ssoRole: 'typed' }];
    act(() => {
      result.current.setSaml('entryPoint', 'https://typed.example');
      result.current.handleSamlToggleChange('forceAuthn', true);
      result.current.setEmailAttributeKeys(['mail', 'typed']);
      result.current.setSamlRoleMappingEntries(mappings);
    });
    state.provider = saml({
      entryPoint: 'https://other.example',
      audience: 'staff',
      emailAttributeKeys: ['other'],
      roleAttributeKeys: ['groups'],
      roleMappings: { member: ['other'] },
    });
    rerender();
    expect(result.current.formValues.samlConfiguration).toMatchObject({
      entryPoint: 'https://typed.example',
      forceAuthn: true,
      audience: 'staff',
      provisioningSecret: '',
    });
    expect(result.current.emailAttributeKeys).toEqual(['mail', 'typed']);
    expect(result.current.roleAttributeKeys).toEqual(['groups']);
    expect(result.current.samlRoleMappingEntries).toEqual(mappings);
  });

  it('starts from the stored values of another provider', () => {
    state.provider = oidc();
    const { result, rerender } = renderHook(({ id }) => useSSOProviderForm(id), { initialProps: { id: 7 } });
    act(() => result.current.setOidc('clientId', 'typed'));
    state.provider = { ...oidc({ clientId: 'second' }), id: 9 };
    rerender({ id: 9 });
    expect(result.current.formValues.oidcConfiguration?.clientId).toBe('second');
  });
});

function SamlEditor() {
  const form = useSSOProviderForm(8);
  return (
    <>
      <SAMLConfigForm form={form} />
      <button onClick={() => form.handleSubmit()}>Save fixture</button>
    </>
  );
}
it('edits SAML identity, signing and provisioning fields through the rendered controls', async () => {
  state.provider = {
    id: 8,
    name: 'SAML',
    type: SsoProviderType.SAML,
    samlConfiguration: {
      entryPoint: 'https://idp.test',
      issuer: 'app',
      certificate: 'existing-certificate',
      spSigningKeyEncryptionKeyId: 'key-id',
      roleMappings: {},
    },
  };
  state.update.mockResolvedValueOnce({});
  const { container } = render(<SamlEditor />);
  expect(screen.getByText('spSigningPrivateKeyHintExisting')).toBeTruthy();
  fireEvent.change(screen.getByLabelText('entryPoint'), { target: { value: 'https://idp.test/saml' } });
  fireEvent.change(screen.getByLabelText('issuer'), { target: { value: 'workshop' } });
  fireEvent.change(screen.getByLabelText('audience'), { target: { value: 'members' } });
  fireEvent.change(screen.getByLabelText('idpIssuer'), { target: { value: 'https://idp.test/entity' } });
  fireEvent.click(screen.getByRole('switch', { name: 'signRequest' }));
  fireEvent.change(screen.getByLabelText('logoutURL'), { target: { value: 'https://idp.test/slo' } });
  const user = userEvent.setup();
  await user.type(screen.getByRole('textbox', { name: 'emailAttributeKeys' }), 'mail{Enter}email{Enter}');
  fireEvent.change(screen.getByLabelText('samlProvisioningSecret'), { target: { value: 'new-secret' } });
  const toggle = container.querySelector('[data-cy="sso-provider-form-saml-provisioning-secret-toggle-button"]');
  if (!toggle) throw new Error('Missing secret visibility control');
  fireEvent.click(toggle);
  expect((screen.getByLabelText('samlProvisioningSecret') as HTMLInputElement).type).toBe('text');
  for (const [field, value] of [
    ['certificate', 'new-certificate'],
    ['spSigningCertificate', 'signing-cert'],
    ['spSigningPrivateKey', 'signing-key'],
  ]) {
    const input = container.querySelector(`[name="samlConfiguration.${field}"]`);
    if (!input) throw new Error(`Missing ${field}`);
    fireEvent.change(input, { target: { value } });
  }
  for (const name of ['wantAssertionsSigned', 'wantAuthnResponseSigned', 'forceAuthn'])
    fireEvent.click(screen.getByRole('switch', { name }));
  fireEvent.click(screen.getByRole('button', { name: 'Save fixture' }));
  await waitFor(() => expect(state.update).toHaveBeenCalledOnce());
  expect(state.update.mock.calls[0][0].body.samlConfiguration).toMatchObject({
    entryPoint: 'https://idp.test/saml',
    issuer: 'workshop',
    audience: 'members',
    certificate: 'new-certificate',
    emailAttributeKeys: ['mail', 'email'],
    provisioningSecret: 'new-secret',
    spSigningCertificate: 'signing-cert',
    spSigningPrivateKey: 'signing-key',
    idpIssuer: 'https://idp.test/entity',
    logoutURL: 'https://idp.test/slo',
    signRequest: true,
    wantAssertionsSigned: true,
    wantAuthnResponseSigned: false,
    forceAuthn: true,
  });
});
function Setup({ saml, id }: { saml: boolean; id?: number }) {
  const urls = useSSOProviderSetupUrls(id, 'de');
  return <SetupInstructionsSection isSamlProvider={saml} setupUrls={urls} onCopy={state.success} />;
}
it('shows pending setup before save and copies the protocol-specific callback after save', () => {
  const view = render(<Setup saml={false} />);
  expect(screen.getAllByText('setupUrlPending').length).toBeGreaterThan(0);
  view.rerender(<Setup saml={false} id={8} />);
  expect(screen.getByText('https://api.example/api/auth/sso/OIDC/8/post-logout')).toBeInTheDocument();
  expect(screen.getByText('https://api.example/api/auth/sso/OIDC/8/backchannel-logout')).toBeInTheDocument();
  expect(screen.getByText('https://api.example/api/auth/sso/OIDC/8/frontchannel-logout')).toBeInTheDocument();
  const copy = () => {
    const button = view.container.querySelector('[data-cy="sso-provider-form-callback-url-copy-button"]');
    if (!button) throw new Error('Missing callback copy control');
    fireEvent.click(button);
  };
  copy();
  expect(state.success).toHaveBeenLastCalledWith('https://api.example/api/auth/sso/OIDC/8/callback');
  view.rerender(<Setup saml id={8} />);
  copy();
  expect(state.success).toHaveBeenLastCalledWith('https://api.example/api/auth/sso/SAML/8/callback');
  expect(screen.queryByText('authentikRedirectRegex')).toBeNull();
  // The help pages of this installation, in the user's language, and in a new tab: the app's router would otherwise
  // take over the same-origin address and show "Page not found".
  for (const link of screen.getAllByRole('link')) expect(link).toHaveAttribute('target', '_blank');
  expect(screen.getByRole('link', { name: 'docsSsoProviders' })).toHaveAttribute(
    'href',
    'https://api.example/docs/#/de/user-management/sso-overview',
  );
  expect(screen.getByRole('link', { name: 'docsAuthentikPermissions' })).toHaveAttribute(
    'href',
    'https://api.example/docs/#/de/user-management/sso-oidc',
  );
});

it('copies setup values and reports unsupported or rejected clipboard operations', async () => {
  const descriptor = Object.getOwnPropertyDescriptor(navigator, 'clipboard');
  const writeText = vi.fn().mockResolvedValue(undefined);
  Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText } });
  try {
    const { result } = renderHook(() => useSSOProviderForm());
    await act(() => result.current.copyValue(''));
    expect(writeText).not.toHaveBeenCalled();
    await act(() => result.current.copyValue('https://app.example/callback'));
    expect(writeText).toHaveBeenCalledWith('https://app.example/callback');
    expect(state.success).toHaveBeenCalledWith({ title: 'copySuccessTitle' });
    writeText.mockRejectedValueOnce(new Error('Permission denied'));
    await act(() => result.current.copyValue('secret'));
    expect(state.error).toHaveBeenLastCalledWith({ title: 'copyFailedTitle', description: 'Permission denied' });
    writeText.mockRejectedValueOnce('unavailable');
    await act(() => result.current.copyValue('secret'));
    expect(state.error).toHaveBeenLastCalledWith({ title: 'copyFailedTitle', description: 'copyFailedDesc' });
    Object.defineProperty(navigator, 'clipboard', { configurable: true, value: undefined });
    await act(() => result.current.copyValue('secret'));
    expect(state.error).toHaveBeenLastCalledWith({ title: 'copyFailedTitle', description: 'copyUnsupported' });
  } finally {
    if (descriptor) Object.defineProperty(navigator, 'clipboard', descriptor);
    else Reflect.deleteProperty(navigator, 'clipboard');
  }
});

it('gives a provider reopened right after a save the saved lists, not the ones from before', () => {
  renderHook(() => useSSOProviderForm(7));
  const saved = { id: 7, oidcConfiguration: { scopes: ['openid', 'new'] } };
  state.updated?.(saved, { path: { id: 7 }, body: {} });
  expect(state.setQueryData).toHaveBeenCalledWith(['GetOneSsoProviderById', { path: { id: 7 } }], saved);
});
