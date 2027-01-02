// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';
import { ApiTokensCard } from './index';
const state = vi.hoisted(() => ({
  loading: false,
  error: false,
  total: 0 as number | undefined,
  tokens: [] as {
    id: number;
    name: string;
    permissionKeys: string[];
    lastUsedAt: string | null;
    expiresAt: string | null;
  }[],
  query: vi.fn(),
  create: vi.fn(),
  revoke: vi.fn(),
  refetch: vi.fn(),
  toast: vi.fn(),
  clipboard: vi.fn(),
}));
vi.mock('@attraccess/plugins-frontend-ui', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@attraccess/plugins-frontend-ui')>()),
  ...(await (() => ({
    useDateTimeLocale: () => 'en-GB',
    useTranslations: () => ({
      t: (key: string, params?: { name?: string }) => (params?.name ? `${key}:${params.name}` : key),
    }),
    DateTimeDisplay: ({ date }: { date: string }) => <span>{date}</span>,
  }))()),
}));
vi.mock('../../../components/permissionPicker/useShownPermissions', () => ({
  useShownPermissions: () => () => true,
}));
vi.mock('../../../components/toastProvider', () => ({ useToastMessage: () => ({ showToast: state.toast }) }));
vi.mock('../../../hooks/useRbacCatalogTranslations', () => ({
  useRbacCatalogTranslations: () => ({ permissionLabel: (key: string) => key }),
}));
vi.mock('../../../components/permissionPicker', () => ({
  PermissionPicker: ({
    permissions,
    onChange,
  }: {
    permissions: { key: string }[];
    onChange: (keys: Set<string>) => void;
  }) => (
    <div>
      {permissions.map((permission) => (
        <button key={permission.key} onClick={() => onChange(new Set([permission.key]))}>
          {permission.key}
        </button>
      ))}
    </div>
  ),
}));
vi.mock('@attraccess/react-query-client', () => ({
  useListPermissions: () => ({
    data: [{ key: 'resources.view' }, { key: 'users.delete' }, { key: 'matter.devices.read', pluginName: 'matter' }],
  }),
  useListApiTokens: (params: unknown) => {
    state.query(params);
    return {
      data: state.total === undefined ? undefined : { data: state.tokens, total: state.total },
      isPending: state.loading,
      isError: state.error,
      refetch: state.refetch,
    };
  },
  useCreateApiToken: () => ({ mutateAsync: state.create }),
  useRevokeApiToken: () => ({ mutateAsync: state.revoke }),
}));
beforeEach(() => {
  vi.clearAllMocks();
  state.loading = false;
  state.error = false;
  state.total = 0;
  state.tokens = [];
  state.create.mockResolvedValue({ token: 'secret-token' });
  state.revoke.mockResolvedValue(undefined);
  Object.defineProperty(navigator, 'clipboard', {
    configurable: true,
    value: { writeText: state.clipboard.mockResolvedValue(undefined) },
  });
});
afterEach(cleanup);
function open(permissions = ['resources.view']) {
  return render(
    <MemoryRouter>
      <ApiTokensCard availablePermissions={permissions} />
    </MemoryRouter>,
  );
}
it('shows loading', () => {
  state.loading = true;
  const view = open();
  expect(view.container.querySelector('.skeleton')).toBeTruthy();
  view.unmount();
});
it('shows that the tokens could not be loaded, with a retry, and no toast', () => {
  state.error = true;
  state.total = undefined;
  open();
  expect(screen.getByText('errors.loadFailed')).toBeTruthy();
  expect(screen.queryByText('empty')).toBeNull();
  fireEvent.click(screen.getByRole('button', { name: 'Retry' }));
  expect(state.refetch).toHaveBeenCalled();
  expect(state.toast).not.toHaveBeenCalled();
  expect(screen.getByLabelText('nameLabel')).toBeTruthy();
});
it('keeps the tokens after a failed refresh and says that they are not current', () => {
  state.error = true;
  state.total = 1;
  state.tokens = [{ id: 1, name: 'CI', permissionKeys: [], lastUsedAt: null, expiresAt: null }];
  open();
  expect(screen.getByText('CI')).toBeTruthy();
  expect(screen.getByRole('alert').textContent).toContain('refreshError');
  expect(screen.queryByText('errors.loadFailed')).toBeNull();
});
it('keeps an empty list after a failed refresh, with the warning instead of the load error', () => {
  state.error = true;
  open();
  expect(screen.getByRole('alert').textContent).toContain('refreshError');
  expect(screen.getByText('empty')).toBeTruthy();
  expect(screen.queryByText('errors.loadFailed')).toBeNull();
});
it('keeps the form and a just-created secret while the list loads again without rows', async () => {
  const view = open();
  fireEvent.change(screen.getByLabelText('nameLabel'), { target: { value: 'Integration' } });
  fireEvent.click(screen.getByRole('button', { name: 'resources.view' }));
  fireEvent.click(screen.getByRole('button', { name: 'actions.create' }));
  expect(await screen.findByDisplayValue('secret-token')).toBeTruthy();
  state.loading = true;
  state.total = undefined;
  view.rerender(
    <MemoryRouter>
      <ApiTokensCard availablePermissions={['resources.view']} />
    </MemoryRouter>,
  );
  expect(view.container.querySelector('.skeleton')).toBeNull();
  expect(screen.getByDisplayValue('secret-token')).toBeTruthy();
  expect(screen.getByLabelText('nameLabel')).toBeTruthy();
});
it('creates a scoped token, exposes its secret once and copies it', async () => {
  open();
  expect(screen.queryByRole('button', { name: 'users.delete' })).toBeNull();
  expect(screen.getByRole('button', { name: 'actions.create' })).toBeDisabled();
  fireEvent.change(screen.getByLabelText('nameLabel'), { target: { value: ' Integration ' } });
  fireEvent.click(screen.getByRole('button', { name: 'resources.view' }));
  fireEvent.click(screen.getByRole('button', { name: 'actions.create' }));
  expect(await screen.findByDisplayValue('secret-token')).toBeTruthy();
  expect(state.create).toHaveBeenCalledWith({
    body: { name: 'Integration', permissionKeys: ['resources.view'], expiresAt: undefined },
  });
  expect(state.refetch).toHaveBeenCalledOnce();
  expect(screen.getByLabelText('nameLabel')).toHaveValue('');
  fireEvent.click(screen.getByRole('button', { name: 'actions.copy' }));
  await waitFor(() => expect(state.toast).toHaveBeenCalledWith({ title: 'success.copied', type: 'success' }));
  expect(state.clipboard).toHaveBeenCalledWith('secret-token');
  fireEvent.click(screen.getByRole('button', { name: 'actions.dismiss' }));
  expect(screen.queryByDisplayValue('secret-token')).toBeNull();
});
it('keeps form input after creation fails', async () => {
  state.create.mockRejectedValue(new Error('Unavailable'));
  open();
  fireEvent.change(screen.getByLabelText('nameLabel'), { target: { value: 'Integration' } });
  const user = userEvent.setup();
  for (const [segment, value] of [
    ['day', '01'],
    ['month', '01'],
    ['year', '2027'],
  ]) {
    await user.click(screen.getByRole('spinbutton', { name: new RegExp(`^${segment},`) }));
    await user.keyboard(value);
  }
  fireEvent.click(screen.getByRole('button', { name: 'resources.view' }));
  fireEvent.click(screen.getByRole('button', { name: 'actions.create' }));
  await waitFor(() => expect(state.toast).toHaveBeenCalledWith({ title: 'errors.createFailed', type: 'error' }));
  expect(state.create).toHaveBeenCalledWith({
    body: {
      name: 'Integration',
      permissionKeys: ['resources.view'],
      expiresAt: new Date('2027-01-01T00:00:00').toISOString(),
    },
  });
  expect(screen.getByLabelText('nameLabel')).toHaveValue('Integration');
  expect(screen.getByRole('spinbutton', { name: /^year,/ })).toHaveTextContent('2027');
  expect(state.refetch).not.toHaveBeenCalled();
});
it('blocks token creation with incomplete expiry segments and allows completion or clearing', async () => {
  state.create.mockRejectedValue(new Error('Unavailable'));
  const user = userEvent.setup();
  open();
  await user.type(screen.getByLabelText('nameLabel'), 'Integration');
  await user.click(screen.getByRole('button', { name: 'resources.view' }));
  const create = screen.getByRole('button', { name: 'actions.create' });
  await user.click(screen.getByRole('spinbutton', { name: /^day,/ }));
  await user.keyboard('23');
  expect(create).toBeDisabled();
  for (const [segment, value] of [
    ['month', '11'],
    ['year', '2026'],
  ]) {
    await user.click(screen.getByRole('spinbutton', { name: new RegExp(`^${segment},`) }));
    await user.keyboard(value);
  }
  expect(create).toBeEnabled();
  await user.click(screen.getByRole('spinbutton', { name: /^day,/ }));
  await user.keyboard('{Backspace}{Backspace}');
  expect(create).toBeDisabled();
  expect(screen.getByText('invalidDate')).toBeInTheDocument();
  await user.click(create);
  expect(state.create).not.toHaveBeenCalled();
  await user.click(screen.getByRole('spinbutton', { name: /^day,/ }));
  await user.keyboard('24');
  expect(create).toBeEnabled();
  await user.click(create);
  await waitFor(() =>
    expect(state.create).toHaveBeenCalledWith({
      body: {
        name: 'Integration',
        permissionKeys: ['resources.view'],
        expiresAt: new Date('2026-11-24T00:00:00').toISOString(),
      },
    }),
  );
  await user.click(screen.getByRole('spinbutton', { name: /^day,/ }));
  await user.keyboard('{Backspace}{Backspace}');
  await user.click(screen.getByRole('button', { name: 'clearExpiry' }));
  expect(create).toBeEnabled();
  await user.click(create);
  await waitFor(() =>
    expect(state.create).toHaveBeenLastCalledWith({
      body: { name: 'Integration', permissionKeys: ['resources.view'], expiresAt: undefined },
    }),
  );
});
it('shows token permissions and dates and handles revocation outcomes', async () => {
  state.tokens = [
    { id: 1, name: 'Integration', permissionKeys: ['resources.view'], lastUsedAt: null, expiresAt: null },
    { id: 2, name: 'Other', permissionKeys: [], lastUsedAt: '2026-09-01', expiresAt: '2027-01-01' },
  ];
  state.total = 2;
  open();
  expect(screen.getByText('neverUsed')).toBeTruthy();
  expect(screen.getByText('neverExpires')).toBeTruthy();
  expect(screen.getByText('2026-09-01')).toBeTruthy();
  const user = userEvent.setup();
  const revoke = async (name: string) => {
    await user.click(screen.getByRole('button', { name: `Actions for ${name}` }));
    await user.click(screen.getByRole('menuitem', { name: 'actions.revoke' }));
    const dialog = await screen.findByRole('alertdialog', { name: `revokeConfirm.title:${name}` });
    await user.click(within(dialog).getByRole('button', { name: 'actions.revoke' }));
    return dialog;
  };
  await user.click(screen.getByRole('button', { name: 'Actions for Integration' }));
  await user.click(screen.getByRole('menuitem', { name: 'actions.revoke' }));
  await user.click(within(await screen.findByRole('alertdialog')).getByRole('button', { name: 'Cancel' }));
  await waitFor(() => expect(screen.queryByRole('alertdialog')).toBeNull());
  expect(state.revoke).not.toHaveBeenCalled();
  await revoke('Integration');
  await waitFor(() => expect(state.toast).toHaveBeenCalledWith({ title: 'success.revoked', type: 'success' }));
  expect(state.revoke).toHaveBeenCalledWith({ path: { id: 1 } });
  expect(state.refetch).toHaveBeenCalledOnce();
  await waitFor(() => expect(screen.queryByRole('alertdialog')).toBeNull());
  state.revoke.mockRejectedValue(new Error('Unavailable'));
  const dialog = await revoke('Other');
  await waitFor(() => expect(state.toast).toHaveBeenCalledWith({ title: 'errors.revokeFailed', type: 'error' }));
  expect(state.refetch).toHaveBeenCalledOnce();
  expect(dialog).toBeInTheDocument();
});
it('offers plugin permission keys the owner holds and scopes a token to them', async () => {
  open(['matter.devices.read']);
  expect(screen.queryByRole('button', { name: 'resources.view' })).toBeNull();
  fireEvent.change(screen.getByLabelText('nameLabel'), { target: { value: 'Matter export' } });
  fireEvent.click(screen.getByRole('button', { name: 'matter.devices.read' }));
  fireEvent.click(screen.getByRole('button', { name: 'actions.create' }));
  await waitFor(() =>
    expect(state.create).toHaveBeenCalledWith({
      body: { name: 'Matter export', permissionKeys: ['matter.devices.read'], expiresAt: undefined },
    }),
  );
});
it('sorts by the pressed column header and searches tokens on the server', async () => {
  state.total = 1;
  state.tokens = [{ id: 1, name: 'CI', permissionKeys: ['resources.view'], lastUsedAt: null, expiresAt: null }];
  open();
  // Without a sort the endpoint keeps its own order.
  expect(state.query).toHaveBeenLastCalledWith({ query: { limit: 10, page: 1, search: undefined } });

  await userEvent.click(screen.getByRole('columnheader', { name: /columns\.lastUsed/ }));
  expect(state.query).toHaveBeenLastCalledWith({
    query: { limit: 10, page: 1, search: undefined, sortBy: 'lastUsedAt', sortDirection: 'asc' },
  });
  await userEvent.click(screen.getByRole('columnheader', { name: /columns\.lastUsed/ }));
  expect(state.query).toHaveBeenLastCalledWith({
    query: { limit: 10, page: 1, search: undefined, sortBy: 'lastUsedAt', sortDirection: 'desc' },
  });

  fireEvent.change(screen.getByLabelText('searchPlaceholder'), { target: { value: ' deploy ' } });
  await waitFor(() =>
    expect(state.query).toHaveBeenLastCalledWith({
      query: { limit: 10, page: 1, search: 'deploy', sortBy: 'lastUsedAt', sortDirection: 'desc' },
    }),
  );
});
