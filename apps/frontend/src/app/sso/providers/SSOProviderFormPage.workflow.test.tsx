import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { SSOProviderFormPage } from './SSOProviderFormPage';
const state = vi.hoisted(() => ({
  permission: true,
  modules: ['sso'],
  loading: false,
  provider: undefined as unknown,
  create: vi.fn(),
  update: vi.fn(),
  success: vi.fn(),
  error: vi.fn(),
  invalidate: vi.fn(),
  providerQueried: vi.fn(),
}));
vi.mock('../../../hooks/useAuth', () => ({ useAuth: () => ({ hasPermission: () => state.permission }) }));
vi.mock('../../../components/toastProvider', () => ({
  useToastMessage: () => ({ success: state.success, error: state.error }),
}));
vi.mock('@tanstack/react-query', () => ({ useQueryClient: () => ({ invalidateQueries: state.invalidate }) }));
vi.mock('@attraccess/react-query-client', async (original) => ({
  ...(await original<typeof import('@attraccess/react-query-client')>()),
  useDiscoverAuthentikOidc: () => ({ data: undefined, isFetching: false }),
  useDiscoverKeycloakOidc: () => ({ data: undefined, isFetching: false }),
  useGetLicenseInformation: () => ({ data: { valid: true, modules: state.modules }, isPending: false }),
  useGetOneSsoProviderById: () => {
    state.providerQueried();
    return { data: state.provider, isLoading: state.loading };
  },
  useCreateOneSsoProvider: () => ({ mutateAsync: state.create, isPending: false }),
  useUpdateOneSsoProvider: () => ({ mutateAsync: state.update, isPending: false }),
  useListRoles: () => ({ data: [], isLoading: false }),
  useGetSsoLogoutUrls: () => ({ data: undefined, isLoading: false }),
}));
vi.mock('../../../components/licenseRefusal/ModuleNotLicensedPage', () => ({
  ModuleNotLicensedPage: ({ refusal, title }: { refusal: { code: string; modules: string[] }; title?: string }) => (
    <p>
      not-licensed {title}: {refusal.code} {refusal.modules.join()}
    </p>
  ),
}));
beforeEach(() => {
  vi.clearAllMocks();
  state.permission = true;
  state.modules = ['sso'];
  state.loading = false;
  state.provider = undefined;
  state.create.mockResolvedValue({ id: 8 });
  state.update.mockResolvedValue({ id: 8 });
});
afterEach(cleanup);
function mount(id = 'new') {
  return render(
    <MemoryRouter initialEntries={[`/settings/sso/providers/${id}`]}>
      <Routes>
        <Route path="/settings/sso/providers/:providerId" element={<SSOProviderFormPage />} />
        <Route path="/settings/sso" element={<p>Provider list</p>} />
        <Route path="/" element={<p>Home</p>} />
      </Routes>
    </MemoryRouter>,
  );
}
const requiredOidc = {
  issuer: 'https://idp.example',
  authorizationURL: 'https://idp.example/auth',
  tokenURL: 'https://idp.example/token',
  userInfoURL: 'https://idp.example/userinfo',
  clientId: 'client',
  clientSecret: 'secret',
};
function input(cy: string) {
  const element = document.querySelector(`[data-cy="sso-provider-form-${cy}-input"]`);
  if (!element) throw new Error(cy);
  return element;
}
function fillRequiredOidcFields() {
  fireEvent.change(input('name'), { target: { value: 'Company login' } });
  for (const [field, value] of [
    ['issuer', 'https://idp.example'],
    ['authorization-url', 'https://idp.example/auth'],
    ['token-url', 'https://idp.example/token'],
    ['user-info-url', 'https://idp.example/userinfo'],
    ['client-id', 'client'],
    ['client-secret', 'secret'],
  ])
    fireEvent.change(input(`oidc-${field}`), { target: { value } });
}
it('edits and saves an OIDC provider with credentials and claim lists through the real form', async () => {
  mount('invalid');
  fillRequiredOidcFields();
  fireEvent.change(screen.getByLabelText(/End-session URL/), { target: { value: 'https://idp.example/logout' } });
  fireEvent.change(screen.getByLabelText(/JWKS URL/), { target: { value: 'https://idp.example/jwks' } });
  const user = userEvent.setup();
  for (const [field, values] of [
    ['scopes', ['openid', 'email']],
    ['username-claims', ['preferred_username', 'sub']],
    ['email-claims', ['email']],
    ['signing-algorithms', ['ES256']],
  ] as const)
    for (const value of values) await user.type(input(`oidc-${field}`), `${value}{Enter}`);
  expect(input('oidc-client-secret')).toHaveAttribute('type', 'password');
  fireEvent.click(document.querySelector('[data-cy="sso-provider-form-oidc-toggle-client-secret-button"]')!);
  expect(input('oidc-client-secret')).toHaveAttribute('type', 'text');
  fireEvent.click(document.querySelector('[data-cy="sso-provider-form-oidc-toggle-client-secret-button"]')!);
  expect(input('oidc-client-secret')).toHaveAttribute('type', 'password');
  fireEvent.click(screen.getByRole('button', { name: 'Save' }));
  await waitFor(() =>
    expect(state.create).toHaveBeenCalledWith({
      body: expect.objectContaining({
        name: 'Company login',
        type: 'OIDC',
        oidcConfiguration: expect.objectContaining({
          issuer: 'https://idp.example',
          endSessionURL: 'https://idp.example/logout',
          jwksURL: 'https://idp.example/jwks',
          signingAlgorithms: ['RS256', 'ES256'],
          clientId: 'client',
          clientSecret: 'secret',
          scopes: ['openid', 'email'],
          usernameClaimPaths: ['preferred_username', 'sub'],
          emailClaimPaths: ['email'],
        }),
      }),
    }),
  );
  expect(await screen.findByText('Provider list')).toBeTruthy();
});
it('switches to SAML and cancels without writing', async () => {
  mount('invalid');
  fireEvent.click(screen.getByRole('button', { name: 'OIDC' }));
  fireEvent.click(await screen.findByRole('option', { name: 'SAML' }));
  expect(screen.getByLabelText(/Entry Point/)).toBeTruthy();
  expect(screen.queryByLabelText(/Client ID/)).toBeNull();
  fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));
  expect(await screen.findByText('Provider list')).toBeTruthy();
  expect(state.create).not.toHaveBeenCalled();
});
it('loads existing providers with a fixed protocol and saves updates', async () => {
  state.provider = {
    id: 8,
    name: 'Existing',
    type: 'OIDC',
    oidcConfiguration: requiredOidc,
  };
  mount('8');
  expect(await screen.findByDisplayValue('Existing')).toBeTruthy();
  expect(screen.getByRole('button', { name: 'OIDC' })).toBeDisabled();
  fireEvent.change(input('name'), { target: { value: 'Renamed' } });
  fireEvent.click(screen.getByRole('button', { name: 'Save' }));
  await waitFor(() =>
    expect(state.update).toHaveBeenCalledWith(
      expect.objectContaining({ path: { id: 8 }, body: expect.objectContaining({ name: 'Renamed' }) }),
    ),
  );
});
it.each([
  { mode: 'create', id: 'new', initial: ['RS256'], added: 'ES256' },
  { mode: 'update', id: '8', initial: ['ES256', 'PS256'], added: 'RS256' },
])('appends signing algorithms in order and never splits on commas on $mode', async ({ mode, id, initial, added }) => {
  if (mode === 'update') {
    state.provider = {
      id: 8,
      name: 'Existing',
      type: 'OIDC',
      oidcConfiguration: { ...requiredOidc, signingAlgorithms: initial },
    };
  }
  mount(id);
  if (mode === 'create') fillRequiredOidcFields();
  const user = userEvent.setup();
  const algorithms = input('oidc-signing-algorithms');
  await user.type(algorithms, 'A,B{Enter}');
  expect(screen.getByText(/cannot contain commas/)).toBeTruthy();
  await user.clear(algorithms);
  await user.type(algorithms, `${added}{Enter}`);
  await user.click(screen.getByRole('button', { name: 'Save' }));
  const mutation = mode === 'update' ? state.update : state.create;
  await waitFor(() =>
    expect(mutation).toHaveBeenCalledWith(
      expect.objectContaining({
        body: expect.objectContaining({
          oidcConfiguration: expect.objectContaining({ signingAlgorithms: [...initial, added] }),
        }),
      }),
    ),
  );
});
it('adds a list entry with Enter without saving the provider', async () => {
  mount();
  const user = userEvent.setup();
  await user.type(input('oidc-scopes'), 'email{Enter}');
  expect(state.create).not.toHaveBeenCalled();
  expect(screen.getByRole('button', { name: /Remove email/ })).toBeTruthy();
});
it('saves an entry that was typed but not added when Save is clicked right away', async () => {
  state.provider = {
    id: 8,
    name: 'Existing',
    type: 'OIDC',
    oidcConfiguration: requiredOidc,
  };
  mount('8');
  expect(await screen.findByDisplayValue('Existing')).toBeTruthy();
  const user = userEvent.setup();
  await user.type(input('oidc-role-claims'), 'realm_access.roles');
  await user.click(screen.getByRole('button', { name: 'Save' }));
  await waitFor(() =>
    expect(state.update).toHaveBeenCalledWith(
      expect.objectContaining({
        body: expect.objectContaining({
          oidcConfiguration: expect.objectContaining({ roleClaimPaths: ['realm_access.roles'] }),
        }),
      }),
    ),
  );
});
it('applies the RS256 default on save when the signing algorithm list is emptied', async () => {
  mount();
  fillRequiredOidcFields();
  const user = userEvent.setup();
  await user.click(screen.getByRole('button', { name: /Remove RS256/ }));
  expect(screen.queryByRole('button', { name: /Remove RS256/ })).toBeNull();
  fireEvent.click(screen.getByRole('button', { name: 'Save' }));
  await waitFor(() =>
    expect(state.create).toHaveBeenCalledWith({
      body: expect.objectContaining({
        oidcConfiguration: expect.objectContaining({ signingAlgorithms: ['RS256'] }),
      }),
    }),
  );
});
it('enforces permission, license and provider loading gates', () => {
  state.permission = false;
  let view = mount();
  expect(screen.getByText('Home')).toBeTruthy();
  view.unmount();
  state.permission = true;
  state.modules = [];
  view = mount('8');
  expect(document.querySelector('[data-cy="sso-provider-form"]')).toBeNull();
  expect(screen.getByText('not-licensed Edit SSO Provider: LICENSE_MODULE_MISSING sso')).toBeTruthy();
  expect(state.providerQueried).not.toHaveBeenCalled();
  view.unmount();
  state.modules = ['sso'];
  state.loading = true;
  mount('8');
  expect(document.querySelector('[data-cy="sso-provider-form-page-loading-spinner"]')).toBeTruthy();
  expect(screen.queryByRole('button', { name: 'Save' })).toBeNull();
});

it('says why a SAML provider cannot be saved while its signing certificate or key is missing', async () => {
  state.provider = {
    id: 8,
    name: 'Existing',
    type: 'SAML',
    samlConfiguration: {
      entryPoint: 'https://idp.example/sso',
      issuer: 'attraccess',
      certificate: 'IDP',
      signRequest: true,
      spSigningCertificate: 'STORED',
      spSigningKeyEncryptionKeyId: 'key-1',
    },
  };
  mount('8');
  await screen.findByDisplayValue('Existing');
  const save = () => screen.getByRole('button', { name: 'Save' });
  const reason = () => screen.queryByText(/need a Service Provider certificate and its private key/);
  expect(save()).toBeEnabled();
  expect(reason()).toBeNull();

  // No certificate at all, then another certificate without the key that belongs to it.
  for (const value of ['', 'OTHER']) {
    fireEvent.change(input('saml-sp-certificate'), { target: { value } });
    expect(save()).toBeDisabled();
    expect(reason()).toBeVisible();
  }
  fireEvent.change(input('saml-sp-private-key'), { target: { value: 'KEY' } });
  expect(save()).toBeEnabled();
  expect(reason()).toBeNull();
});
