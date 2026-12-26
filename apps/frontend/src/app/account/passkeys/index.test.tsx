import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import userEvent from '@testing-library/user-event';
import { PasskeysCard } from './index';
import { failedQuery, retryingQuery } from '../../../test-utils/failedQuery';
const state = vi.hoisted(() => ({
  supported: true,
  loading: false,
  failure: undefined as object | undefined,
  keys: [] as { id: number; name: string; lastUsedAt?: string }[],
  getOptions: vi.fn(),
  register: vi.fn(),
  verify: vi.fn(),
  remove: vi.fn(),
  refetch: vi.fn(),
  toast: vi.fn(),
  apiError: vi.fn(),
  options: {} as object,
  refetchOptions: vi.fn(),
}));
vi.mock('@attraccess/plugins-frontend-ui', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@attraccess/plugins-frontend-ui')>()),
  ...(await (() => ({
    useTranslations: () => ({
      t: (key: string, params?: { name?: string }) => (params?.name ? `${key}:${params.name}` : key),
    }),
    DateTimeDisplay: ({ date }: { date: string }) => <span>{date}</span>,
  }))()),
}));
vi.mock('../../../components/toastProvider', () => ({
  useToastMessage: () => ({ showToast: state.toast, apiError: state.apiError }),
}));
vi.mock('@simplewebauthn/browser', () => ({
  browserSupportsWebAuthn: () => state.supported,
  startRegistration: state.register,
}));
vi.mock('@attraccess/react-query-client', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@attraccess/react-query-client')>()),
  useGetIdentityCheckOptions: () => ({ data: state.options, isError: false, refetch: state.refetchOptions }),
  getPasskeyRegistrationOptions: state.getOptions,
  verifyPasskeyRegistration: state.verify,
  useListPasskeys: () => state.failure ?? { data: state.keys, isLoading: state.loading, refetch: state.refetch },
  useDeletePasskey: () => ({ mutateAsync: state.remove }),
}));
beforeEach(() => {
  vi.clearAllMocks();
  state.options = { requirement: 'not_required', methods: [], twoFactorCodeRequired: false };
  state.supported = true;
  state.loading = false;
  state.failure = undefined;
  state.keys = [];
  state.getOptions.mockResolvedValue({ data: { options: { challenge: 'challenge' } } });
  state.register.mockResolvedValue({ id: 'credential' });
  state.verify.mockResolvedValue({ data: undefined });
  state.remove.mockResolvedValue(undefined);
  state.refetch.mockResolvedValue(undefined);
});
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});
it('hides unsupported browsers and displays loading and empty states', () => {
  state.supported = false;
  const view = render(<PasskeysCard />, { wrapper: MemoryRouter });
  expect(view.container).toBeEmptyDOMElement();
  view.unmount();
  state.supported = true;
  state.loading = true;
  const loading = render(<PasskeysCard />, { wrapper: MemoryRouter });
  expect(loading.container.querySelector('.skeleton')).toBeTruthy();
  loading.unmount();
  state.loading = false;
  render(<PasskeysCard />, { wrapper: MemoryRouter });
  expect(screen.getByText('empty')).toBeTruthy();
});
it.each([' Laptop ', ''])('registers a passkey with name %s and refreshes the list', async (name) => {
  render(<PasskeysCard />, { wrapper: MemoryRouter });
  fireEvent.change(screen.getByRole('textbox', { name: 'nameLabel' }), { target: { value: name } });
  fireEvent.click(screen.getByRole('button', { name: 'actions.add' }));
  await waitFor(() => expect(state.toast).toHaveBeenCalledWith({ title: 'success.added', type: 'success' }));
  expect(state.register).toHaveBeenCalledWith({ optionsJSON: { challenge: 'challenge' } });
  expect(state.verify).toHaveBeenCalledWith(
    expect.objectContaining({ body: { response: { id: 'credential' }, name: name.trim() || undefined } }),
  );
  expect(state.refetch).toHaveBeenCalledOnce();
  expect(screen.getByRole('textbox', { name: 'nameLabel' })).toHaveValue('');
});
it.each(['NotAllowedError', 'AbortError', 'NetworkError'])(
  'handles registration failure %s and enables retry',
  async (name) => {
    const errorLog = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    state.register.mockRejectedValue(Object.assign(new Error('Registration failed'), { name }));
    render(<PasskeysCard />, { wrapper: MemoryRouter });
    fireEvent.click(screen.getByRole('button', { name: 'actions.add' }));
    await waitFor(() => expect(state.register).toHaveBeenCalledOnce());
    await waitFor(() => expect(screen.getByRole('button', { name: 'actions.add' })).not.toBeDisabled());
    expect(state.verify).not.toHaveBeenCalled();
    if (name === 'NetworkError') {
      expect(state.apiError).toHaveBeenCalledWith(expect.objectContaining({ baseTranslationKey: 'apiErrors' }));
      expect(errorLog).toHaveBeenCalled();
    } else {
      expect(state.toast).not.toHaveBeenCalled();
      expect(errorLog).not.toHaveBeenCalled();
    }
  },
);
it('asks for the identity check before it registers a passkey', async () => {
  state.options = { requirement: 'required', methods: ['password'], twoFactorCodeRequired: false };
  const { container } = render(<PasskeysCard />, { wrapper: MemoryRouter });
  expect(screen.getByRole('button', { name: 'actions.add' })).toBeDisabled();
  fireEvent.change(container.querySelector('input[autocomplete="current-password"]') as HTMLInputElement, {
    target: { value: 'old' },
  });
  fireEvent.click(screen.getByRole('button', { name: 'actions.add' }));
  await waitFor(() => expect(state.verify).toHaveBeenCalledOnce());
  expect(state.getOptions).toHaveBeenCalledWith({
    body: { identityCheck: { method: 'password', currentPassword: 'old' } },
    throwOnError: true,
  });
  // The proof works once, so the form asks again.
  await waitFor(() => expect(screen.getByRole('button', { name: 'actions.add' })).toBeDisabled());
  expect(state.refetchOptions).toHaveBeenCalled();
});
it('lists last-use information and handles successful and failed deletion', async () => {
  vi.spyOn(console, 'error').mockImplementation(() => undefined);
  state.keys = [
    { id: 1, name: 'Laptop' },
    { id: 2, name: 'Phone', lastUsedAt: '2026-09-01' },
  ];
  render(<PasskeysCard />, { wrapper: MemoryRouter });
  expect(screen.getByText('neverUsed')).toBeTruthy();
  expect(screen.getByText('2026-09-01')).toBeTruthy();
  const user = userEvent.setup();
  const remove = async (id: number, name: string) => {
    await user.click(screen.getByRole('button', { name: `Actions for ${name}` }));
    await user.click(screen.getByRole('menuitem', { name: 'actions.delete' }));
    expect(await screen.findByRole('alertdialog', { name: `deleteConfirm.title:${name}` })).toBeInTheDocument();
    await user.click(document.querySelector(`[data-cy="passkey-delete-confirm-${id}"]`) as HTMLElement);
  };
  await remove(1, 'Laptop');
  await waitFor(() => expect(state.toast).toHaveBeenCalledWith({ title: 'success.deleted', type: 'success' }));
  expect(state.remove).toHaveBeenCalledWith({ path: { id: 1 } });
  // Without this the page would still offer a passkey that is gone.
  expect(state.refetchOptions).toHaveBeenCalledOnce();
  expect(state.refetch).toHaveBeenCalledOnce();
  await waitFor(() => expect(screen.queryByRole('alertdialog')).toBeNull());
  state.remove.mockRejectedValue(new Error('Unavailable'));
  await remove(2, 'Phone');
  await waitFor(() => expect(state.toast).toHaveBeenCalledWith({ title: 'errors.deleteFailed', type: 'error' }));
  expect(state.refetch).toHaveBeenCalledOnce();
  expect(screen.getByRole('alertdialog')).toBeInTheDocument();
});
it('deletes a passkey only after the confirmation, not on cancel', async () => {
  state.keys = [{ id: 1, name: 'Laptop' }];
  render(<PasskeysCard />, { wrapper: MemoryRouter });
  const user = userEvent.setup();
  await user.click(screen.getByRole('button', { name: 'Actions for Laptop' }));
  await user.click(screen.getByRole('menuitem', { name: 'actions.delete' }));
  const dialog = await screen.findByRole('alertdialog', { name: 'deleteConfirm.title:Laptop' });
  expect(state.remove).not.toHaveBeenCalled();
  await user.click(within(dialog).getByRole('button', { name: 'Cancel' }));
  await waitFor(() => expect(screen.queryByRole('alertdialog')).toBeNull());
  expect(state.remove).not.toHaveBeenCalled();
});

it('shows that the passkeys could not be loaded, with a retry', () => {
  const failure = failedQuery();
  state.failure = failure;
  render(<PasskeysCard />, { wrapper: MemoryRouter });
  expect(screen.getByText('Could not load the entries')).toBeTruthy();
  expect(screen.queryByText('empty')).toBeNull();
  fireEvent.click(screen.getByRole('button', { name: 'Retry' }));
  expect(failure.refetch).toHaveBeenCalled();
  expect(screen.getByRole('button', { name: 'actions.add' })).toBeTruthy();
});

it('keeps the error and the add form while a retry runs', () => {
  state.failure = failedQuery();
  const view = render(<PasskeysCard />, { wrapper: MemoryRouter });
  state.failure = retryingQuery();
  view.rerender(<PasskeysCard />);
  expect(screen.getByText('Could not load the entries')).toBeTruthy();
  expect(screen.getByRole('button', { name: 'Retry' }).getAttribute('data-pending')).toBe('true');
  expect(screen.getByRole('button', { name: 'actions.add' })).toBeTruthy();
});

it('keeps the list after a failed refresh, and says that it may be out of date', () => {
  state.failure = failedQuery({ data: [{ id: 1, name: 'Laptop' }] });
  render(<PasskeysCard />, { wrapper: MemoryRouter });
  expect(screen.getByRole('alert').textContent).toContain('refreshError');
  expect(screen.getByText('Laptop')).toBeTruthy();
});
