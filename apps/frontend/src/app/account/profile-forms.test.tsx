import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  ApiError,
  UseGetOneUserByIdKeyFn,
  useGetCurrentKey,
  useGetOneUserByIdKey,
  useFindManyKey,
} from '@attraccess/react-query-client';
import { EmailForm } from './email';
import { UsernameForm } from './username';
import { ChangeEmailForm } from '../user-management/details/components/changeEmail';
import { ChangeUsernameForm } from '../user-management/details/components/changeUsername';
const state = vi.hoisted(() => ({
  user: { username: 'member', email: 'member@example.test' },
  mutate: vi.fn(),
  invalidate: vi.fn(),
  success: vi.fn(),
  error: vi.fn(),
  apiError: vi.fn(),
  sso: 'licensed',
  options: {} as { onSuccess: (saved: unknown, variables: unknown) => void; onError: (error: unknown) => void },
}));
vi.mock('@attraccess/plugins-frontend-ui', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@attraccess/plugins-frontend-ui')>()),
  ...(await (() => ({ useTranslations: () => ({ t: (key: string) => key, tExists: () => true }) }))()),
}));
vi.mock('../../components/licenseRefusal/useModuleLicense', () => ({
  useModuleLicense: () => ({ status: state.sso, refusal: null }),
}));
vi.mock('../../components/toastProvider', () => ({
  useToastMessage: () => ({ success: state.success, error: state.error, apiError: state.apiError }),
}));
vi.mock('@tanstack/react-query', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@tanstack/react-query')>()),
  useQueryClient: () => ({ invalidateQueries: state.invalidate }),
}));
vi.mock('@attraccess/react-query-client', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@attraccess/react-query-client')>();
  const mutation = (_mutationKey: unknown, options: typeof state.options) => {
    state.options = options;
    return { mutate: state.mutate, mutateAsync: state.mutate };
  };
  return {
    ...actual,
    useGetCurrent: () => ({ data: state.user }),
    useGetOneUserById: () => ({ data: state.user }),
    useGetIdentityCheckOptions: () => ({
      data: { requirement: 'not_required', methods: [], twoFactorCodeRequired: false },
      refetch: vi.fn(),
    }),
    useChangeMyEmail: mutation,
    useChangeMyUsername: mutation,
    useChangeUserEmail: mutation,
    useChangeUserUsername: mutation,
  };
});
beforeEach(() => {
  vi.clearAllMocks();
  state.mutate.mockResolvedValue(undefined);
  state.sso = 'licensed';
});
afterEach(cleanup);
function apiError(message: unknown) {
  return new ApiError(
    { method: 'POST', url: '/users' },
    { url: '/users', ok: false, status: 400, statusText: 'Bad Request', body: { message } },
    'Rejected',
  );
}
describe.each([
  { name: 'my email', email: true, admin: false, component: <EmailForm /> },
  { name: 'user email', email: true, admin: true, component: <ChangeEmailForm userId={7} /> },
  { name: 'my username', email: false, admin: false, component: <UsernameForm /> },
  { name: 'user username', email: false, admin: true, component: <ChangeUsernameForm userId={7} /> },
])('$name', ({ component, email, admin }) => {
  it('saves the edited value and refreshes affected user data', async () => {
    render(component);
    const label = email ? (admin ? 'email.label' : 'email.newLabel') : 'username.label';
    const input = screen.getByRole('textbox', { name: label });
    if (email) {
      expect(screen.getByRole('button', { name: 'actions.save' })).toBeDisabled();
      fireEvent.change(input, { target: { value: 'bad-address' } });
      expect(screen.getByRole('button', { name: 'actions.save' })).toBeDisabled();
    } else expect(input).toHaveValue('member');
    fireEvent.change(input, { target: { value: email ? ' new@example.test ' : 'new-name' } });
    fireEvent.click(screen.getByRole('button', { name: 'actions.save' }));
    if (email) {
      expect(await screen.findByText('modal.warning')).toBeTruthy();
      expect(state.mutate).not.toHaveBeenCalled();
      fireEvent.click(screen.getByRole('button', { name: 'actions.cancel' }));
      expect(state.mutate).not.toHaveBeenCalled();
      fireEvent.click(screen.getByRole('button', { name: 'actions.save' }));
      fireEvent.click(await screen.findByRole('button', { name: 'actions.confirm' }));
    }
    expect(state.mutate).toHaveBeenCalledWith({
      ...(admin ? { path: { id: 7 } } : {}),
      body: email ? { email: 'new@example.test' } : { username: 'new-name' },
    });
    const [submitted] = state.mutate.mock.calls[0];
    act(() => state.options.onSuccess({ ...state.user, ...submitted.body }, submitted));
    expect(state.invalidate.mock.calls).toEqual(
      admin
        ? [
            [{ queryKey: email ? UseGetOneUserByIdKeyFn({ path: { id: 7 } }) : [useGetOneUserByIdKey] }],
            [{ queryKey: [useFindManyKey] }],
          ]
        : [[{ queryKey: [useGetCurrentKey] }]],
    );
    expect(state.success).toHaveBeenCalledWith({ title: 'messages.updated' });
  });
  it('shows server validation, transport and fallback errors without treating them as success', () => {
    render(component);
    if (email) {
      // The API sends a code that the page translates.
      const failure = apiError('UserPermissionsExceedYourOwn');
      act(() => state.options.onError(failure));
      expect(state.apiError).toHaveBeenCalledWith(
        expect.objectContaining({ error: failure, baseTranslationKey: 'apiErrors' }),
      );
      expect(state.success).not.toHaveBeenCalled();
      expect(state.invalidate).not.toHaveBeenCalled();
      return;
    }
    for (const [failure, expected] of [
      [apiError(['Already taken', 'Other']), 'Already taken'],
      [apiError('Unavailable'), 'Unavailable'],
      [apiError('  '), 'errors.updateFailed'],
      [new Error('Network offline'), 'Network offline'],
      [{}, 'errors.updateFailed'],
    ] as const) {
      act(() => state.options.onError(failure));
      expect(state.error).toHaveBeenLastCalledWith({ title: expected });
    }
    act(() => state.options.onError(apiError('Allowed ONCE PER DAY')));
    expect(state.error).toHaveBeenLastCalledWith({ title: 'errors.oncePerDay' });
    expect(state.success).not.toHaveBeenCalled();
    expect(state.invalidate).not.toHaveBeenCalled();
  });
});
describe('changing a username while the user is loaded again', () => {
  const form = <ChangeUsernameForm userId={7} />;
  const input = () => screen.getByRole('textbox', { name: 'username.label' });
  const stored = state.user;
  afterEach(() => {
    state.user = stored;
  });

  it('keeps the typed name when something else about the user changed', () => {
    const view = render(form);
    fireEvent.change(input(), { target: { value: 'typed' } });
    state.user = { ...stored, email: 'changed@example.test' };
    view.rerender(<ChangeUsernameForm userId={7} />);
    expect(input()).toHaveValue('typed');
  });

  it('starts from the stored name of another user', () => {
    const view = render(form);
    fireEvent.change(input(), { target: { value: 'typed' } });
    state.user = { ...stored, username: 'second' };
    view.rerender(<ChangeUsernameForm userId={8} />);
    expect(input()).toHaveValue('second');
  });

  it('shows the stored name after a save, and later names from the server', () => {
    const view = render(form);
    fireEvent.change(input(), { target: { value: ' Typed ' } });
    act(() =>
      state.options.onSuccess({ ...stored, username: 'typed' }, { path: { id: 7 }, body: { username: ' Typed ' } }),
    );
    expect(input()).toHaveValue('typed');
    state.user = { ...stored, username: 'renamed' };
    view.rerender(<ChangeUsernameForm userId={7} />);
    expect(input()).toHaveValue('renamed');
  });
});

describe('changing the username of another user', () => {
  const form = <ChangeUsernameForm userId={7} />;
  const stored = state.user;
  afterEach(() => {
    state.user = stored;
  });

  it('is not offered for SSO users', () => {
    state.user = { ...stored, authenticationDetails: [{ type: 'sso', providerId: 1 }] } as typeof stored;
    render(form);
    expect(screen.getByRole('textbox', { name: 'username.label' })).toHaveAttribute('readonly');
    expect(screen.getByText('username.ssoManaged')).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'actions.save' })).toBeNull();
  });

  it('is offered for a linked user while the SSO module is missing', () => {
    state.sso = 'missing';
    state.user = { ...stored, authenticationDetails: [{ type: 'sso', providerId: 1 }] } as typeof stored;
    render(form);
    expect(screen.getByRole('textbox', { name: 'username.label' })).not.toHaveAttribute('readonly');
    expect(screen.getByRole('button', { name: 'actions.save' })).toBeTruthy();
  });

  it('says in words that the name is taken', () => {
    render(form);
    act(() => state.options.onError(apiError('Username already exists')));
    expect(state.error).toHaveBeenCalledWith({ title: 'errors.taken' });
  });
});
