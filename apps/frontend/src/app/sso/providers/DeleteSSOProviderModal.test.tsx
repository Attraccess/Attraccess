import '@testing-library/jest-dom/vitest';
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { focusManager, QueryClient, QueryClientProvider, useQuery } from '@tanstack/react-query';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { useTranslationState } from '@attraccess/plugins-frontend-ui';
import type { SsoProvider } from '@attraccess/react-query-client';
import { DeleteSSOProviderModal } from './DeleteSSOProviderModal';

const mocks = vi.hoisted(() => ({
  impact: vi.fn(),
  mutateAsync: vi.fn(),
  success: vi.fn(),
  warning: vi.fn(),
  error: vi.fn(),
  licenseRefusal: vi.fn((_error: unknown) => false),
}));

vi.mock('@attraccess/react-query-client', async () => {
  const { useQuery, useMutation } = await import('@tanstack/react-query');
  return {
    useGetSsoProviderRoleImpactKey: 'impact',
    useGetSsoProviderRoleImpact: (_params: unknown, _key: unknown, options: object) =>
      useQuery({ queryKey: ['impact'], queryFn: mocks.impact, ...options }),
    useDeleteOneSsoProvider: () => useMutation({ mutationFn: mocks.mutateAsync }),
  };
});
vi.mock('../../../components/toastProvider', () => ({
  useToastMessage: () => ({
    success: mocks.success,
    warning: mocks.warning,
    error: mocks.error,
    licenseRefusal: mocks.licenseRefusal,
  }),
}));

const impact = (affectedUserCount: number, overrides: object = {}) => ({
  affectedUserCount,
  hasRoleAssignments: affectedUserCount > 0,
  deleteRolesRefusal: null,
  ...overrides,
});
const failure = (message: string, status: number) =>
  Object.assign(new Error(message), { status, body: { message, statusCode: status } });
const NONE_KEPT = { self: 0, missingPermissions: 0, activeSession: 0, lastAdministrator: 0 };
const deletion = (overrides: object = {}) => ({
  keptUsers: 0,
  deletedUsers: 0,
  keptReasons: NONE_KEPT,
  emailSent: false,
  ...overrides,
});
const toast = () => mocks.success.mock.calls[0][0].description;
const onClose = vi.fn();
const loadList = vi.fn(async () => []);
/** Any list on the page behind the dialog. */
const ListBehind = () => {
  useQuery({ queryKey: ['users'], queryFn: loadList });
  return null;
};
const open = () =>
  render(
    <QueryClientProvider client={new QueryClient()}>
      <ListBehind />
      <DeleteSSOProviderModal provider={{ id: 7, name: 'Company', type: 'OIDC' } as SsoProvider} onClose={onClose} />
    </QueryClientProvider>,
  );
const confirm = () => screen.getByRole('button', { name: 'Delete' });
const keep = () => screen.getByRole('radio', { name: /Keep as manual roles/ });
const remove = () => screen.getByRole('radio', { name: /Delete roles/ });
const sent = () => mocks.mutateAsync.mock.calls[0][0];

describe('DeleteSSOProviderModal', () => {
  beforeEach(() => {
    mocks.impact.mockReset().mockResolvedValue(impact(3));
    mocks.mutateAsync.mockReset().mockResolvedValue(deletion());
    mocks.success.mockReset();
    mocks.warning.mockReset();
    mocks.error.mockReset();
    mocks.licenseRefusal.mockReset().mockReturnValue(false);
    onClose.mockReset();
    loadList.mockClear();
  });
  afterEach(() => {
    cleanup();
    useTranslationState.setState({ language: 'en' });
  });

  it.each([
    ['convert', keep],
    ['delete', remove],
  ])('shows the count, preselects nothing and deletes with the chosen handling (%s)', async (handling, option) => {
    open();

    expect(await screen.findByText(/^3 users hold roles from this provider/)).toBeInTheDocument();
    expect(keep()).not.toBeChecked();
    expect(remove()).not.toBeChecked();
    expect(confirm()).toBeDisabled();
    expect(remove()).toHaveAccessibleDescription(expect.stringContaining('last administrator keeps their role'));

    await userEvent.click(option());
    await userEvent.click(confirm());

    await waitFor(() => expect(onClose).toHaveBeenCalled());
    expect(sent()).toEqual({ path: { id: 7 }, query: { roleHandling: handling } });
    expect(mocks.success).toHaveBeenCalled();
    // the page behind is reloaded, the question about the deleted provider is not asked again
    await waitFor(() => expect(loadList).toHaveBeenCalledTimes(2));
    expect(mocks.impact).toHaveBeenCalledTimes(1);
  });

  it.each([
    [false, undefined],
    [true, 'convert'],
  ])('asks only for confirmation when nobody is affected (assignments: %s)', async (hasRoleAssignments, handling) => {
    mocks.impact.mockResolvedValue(impact(0, { hasRoleAssignments }));
    open();

    await waitFor(() => expect(confirm()).toBeEnabled());
    expect(screen.queryByRole('radio')).toBeNull();
    await userEvent.click(confirm());

    await waitFor(() => expect(onClose).toHaveBeenCalled());
    expect(sent()).toEqual({ path: { id: 7 }, query: { roleHandling: handling } });
  });

  it('does not allow deleting while the number loads', () => {
    mocks.impact.mockReturnValue(new Promise(() => undefined));
    open();

    expect(screen.getByText('Checking who is affected…')).toBeInTheDocument();
    expect(confirm()).toBeDisabled();
  });

  it('shows a failed load with a retry instead of treating it as nobody', async () => {
    mocks.impact.mockRejectedValueOnce(new Error('offline'));
    open();

    expect(await screen.findByText(/Could not check who is affected/)).toBeInTheDocument();
    expect(confirm()).toBeDisabled();

    await userEvent.click(screen.getByRole('button', { name: 'Try again' }));
    expect(await screen.findByText(/^3 users/)).toBeInTheDocument();
  });

  it.each([
    ['MISSING_ROLE_MANAGEMENT', 'needs the permission “Manage User Roles”'],
    ['ROLES_EXCEED_OWN_PERMISSIONS', 'grant permissions you do not have'],
  ])('disables "delete roles" with the reason (%s)', async (deleteRolesRefusal, text) => {
    mocks.impact.mockResolvedValue(impact(1, { deleteRolesRefusal }));
    open();

    expect(await screen.findByText(/^1 user holds roles/)).toBeInTheDocument();
    expect(remove()).toBeDisabled();
    expect(keep()).toBeEnabled();
    const reason = screen.getByText(text, { exact: false });
    // readable outside the dimmed option, and still announced with it
    expect(remove()).not.toContainElement(reason);
    expect(remove()).toHaveAccessibleDescription(expect.stringContaining(text));
  });

  it('reloads and offers the choice when roles appeared meanwhile', async () => {
    mocks.impact.mockResolvedValueOnce(impact(0)).mockResolvedValue(impact(2));
    mocks.mutateAsync.mockRejectedValueOnce(failure('Conflict', 409));
    open();

    await waitFor(() => expect(confirm()).toBeEnabled());
    await userEvent.click(confirm());

    expect(await screen.findByText(/^2 users/)).toBeInTheDocument();
    expect(screen.getByText(/in the meantime/)).toBeInTheDocument();
    // the pressed button was disabled by the reload: the focus stays in the dialog, so Esc still closes it
    expect(screen.getByRole('dialog')).toContainElement(document.activeElement as HTMLElement);
    expect(document.activeElement).not.toBe(confirm());
    expect(confirm()).toBeDisabled();
    expect(onClose).not.toHaveBeenCalled();
    expect(mocks.error).not.toHaveBeenCalled();
  });

  it.each(['loading the number', 'deleting'])('closes when %s finds the provider already deleted', async (when) => {
    const gone = failure('Not Found', 404);
    mocks.impact.mockResolvedValue(impact(0));
    if (when === 'deleting') mocks.mutateAsync.mockRejectedValueOnce(gone);
    else mocks.impact.mockRejectedValue(gone);
    open();

    if (when === 'deleting') {
      await waitFor(() => expect(confirm()).toBeEnabled());
      await userEvent.click(confirm());
    }

    await waitFor(() => expect(onClose).toHaveBeenCalled());
    expect(mocks.warning).toHaveBeenCalledWith({ title: 'This provider had already been deleted.' });
    expect(mocks.error).not.toHaveBeenCalled();
    expect(mocks.success).not.toHaveBeenCalled();
    await waitFor(() => expect(loadList).toHaveBeenCalledTimes(2));
  });

  it('sends one request for a double press that arrives before the button shows it is busy', async () => {
    mocks.mutateAsync.mockReturnValue(new Promise(() => undefined));
    mocks.impact.mockResolvedValue(impact(0));
    open();

    await waitFor(() => expect(confirm()).toBeEnabled());
    const button = confirm();
    act(() => {
      fireEvent.click(button);
      fireEvent.click(button);
    });

    await waitFor(() => expect(mocks.mutateAsync).toHaveBeenCalled());
    expect(mocks.mutateAsync).toHaveBeenCalledTimes(1);
  });

  it('announces why deleting the users is no longer offered', async () => {
    const users = (mayDeleteUsers: boolean) =>
      impact(0, {
        linkedUserCount: 2,
        ownAccountLinked: false,
        emailConfigured: true,
        mayDeleteUsers,
        deletableUserCount: 2,
        keptUsers: NONE_KEPT,
        afterUserDeletion: { affectedUserCount: 0, deleteRolesRefusal: null },
      });
    mocks.impact.mockResolvedValueOnce(users(true)).mockResolvedValue(users(false));
    mocks.mutateAsync.mockRejectedValueOnce(failure('MISSING_USER_DELETE', 403));
    open();

    await userEvent.click(await screen.findByRole('radio', { name: /Delete the users/ }));
    await userEvent.click(confirm());

    await waitFor(() => expect(screen.getByRole('alert')).toHaveTextContent('Delete Users'));
    expect(screen.getByRole('radio', { name: /Delete the users/ })).toBeDisabled();
    expect(confirm()).toBeDisabled();
    expect(mocks.error).not.toHaveBeenCalled();
  });

  it('stays open and reports other failures', async () => {
    mocks.mutateAsync.mockRejectedValueOnce(new Error('Nope'));
    mocks.impact.mockResolvedValue(impact(0));
    open();

    await waitFor(() => expect(confirm()).toBeEnabled());
    await userEvent.click(confirm());

    await waitFor(() => expect(mocks.error).toHaveBeenCalledWith(expect.objectContaining({ description: 'Nope' })));
    expect(onClose).not.toHaveBeenCalled();
  });

  it('does not trust the old number when reloading it after a conflict fails', async () => {
    mocks.impact.mockResolvedValueOnce(impact(0)).mockRejectedValue(new Error('offline'));
    mocks.mutateAsync.mockRejectedValueOnce(failure('Conflict', 409));
    open();

    await waitFor(() => expect(confirm()).toBeEnabled());
    await userEvent.click(confirm());

    expect(await screen.findByRole('alert')).toHaveTextContent('Could not check who is affected');
    expect(confirm()).toBeDisabled();
  });

  it('reloads and says why when deleting the roles is refused meanwhile', async () => {
    mocks.impact
      .mockResolvedValueOnce(impact(2))
      .mockResolvedValue(impact(2, { deleteRolesRefusal: 'ROLES_EXCEED_OWN_PERMISSIONS' }));
    mocks.mutateAsync.mockRejectedValueOnce(failure('Forbidden', 403));
    open();

    await screen.findByText(/^2 users/);
    await userEvent.click(remove());
    await userEvent.click(confirm());

    expect(await screen.findByRole('alert')).toHaveTextContent('grant permissions you do not have');
    expect(remove()).not.toBeChecked();
    expect(confirm()).toBeDisabled();
    expect(mocks.error).not.toHaveBeenCalled();
  });

  it('reports a refusal that has nothing to do with deleting the roles', async () => {
    mocks.impact.mockResolvedValue(impact(3, { deleteRolesRefusal: 'MISSING_ROLE_MANAGEMENT' }));
    mocks.mutateAsync.mockRejectedValueOnce(failure('Forbidden', 403));
    open();

    await screen.findByText(/^3 users/);
    await userEvent.click(keep());
    await userEvent.click(confirm());

    await waitFor(() =>
      expect(mocks.error).toHaveBeenCalledWith(expect.objectContaining({ description: 'Forbidden' })),
    );
  });

  it('leaves a license refusal to the shared license message', async () => {
    const refusal = failure('Forbidden', 403);
    mocks.mutateAsync.mockRejectedValueOnce(refusal);
    mocks.licenseRefusal.mockReturnValue(true);
    open();

    await screen.findByText(/^3 users/);
    await userEvent.click(keep());
    await userEvent.click(confirm());

    await waitFor(() => expect(mocks.licenseRefusal).toHaveBeenCalledWith(refusal));
    expect(mocks.error).not.toHaveBeenCalled();
    expect(onClose).not.toHaveBeenCalled();
  });

  it('closes on Cancel without deleting', async () => {
    open();
    await userEvent.click(await screen.findByRole('button', { name: 'Cancel' }));

    expect(onClose).toHaveBeenCalledTimes(1);
    expect(mocks.mutateAsync).not.toHaveBeenCalled();
  });

  it('cannot be closed while deleting, so that the result is not lost', async () => {
    let finish!: () => void;
    mocks.mutateAsync.mockReturnValue(new Promise((resolve) => (finish = () => resolve(deletion()))));
    mocks.impact.mockResolvedValue(impact(0));
    open();

    await waitFor(() => expect(confirm()).toBeEnabled());
    await userEvent.click(confirm());
    await waitFor(() => expect(screen.getByRole('button', { name: 'Cancel' })).toBeDisabled());
    await userEvent.keyboard('{Escape}');
    expect(onClose).not.toHaveBeenCalled();

    finish();
    await waitFor(() => expect(onClose).toHaveBeenCalledTimes(1));
  });

  it('keeps the choice when the user returns to the tab', async () => {
    open();
    await screen.findByText(/^3 users/);
    await userEvent.click(keep());

    focusManager.setFocused(false);
    focusManager.setFocused(true);
    await waitFor(() => expect(loadList).toHaveBeenCalledTimes(2));
    focusManager.setFocused(undefined);

    expect(mocks.impact).toHaveBeenCalledTimes(1);
    expect(keep()).toBeChecked();
  });

  const userImpact = (overrides: object = {}) =>
    impact(0, {
      linkedUserCount: 4,
      ownAccountLinked: false,
      emailConfigured: true,
      mayDeleteUsers: true,
      deletableUserCount: 2,
      keptUsers: { ...NONE_KEPT, activeSession: 2 },
      afterUserDeletion: { affectedUserCount: 0, deleteRolesRefusal: null },
      ...overrides,
    });
  const keepUsers = () => screen.getByRole('radio', { name: /Keep the users/ });
  const deleteUsers = () => screen.getByRole('radio', { name: /Delete the users/ });

  it.each([
    ['keep', keepUsers],
    ['delete', deleteUsers],
  ])('asks what happens to the users, preselecting nothing (%s)', async (userHandling, option) => {
    mocks.impact.mockResolvedValue(userImpact());
    open();

    expect(await screen.findByText(/^4 users sign in with this provider/)).toBeInTheDocument();
    expect(keepUsers()).not.toBeChecked();
    expect(deleteUsers()).not.toBeChecked();
    expect(confirm()).toBeDisabled();
    expect(screen.getByText('What should happen to these users?')).toBeVisible();

    await userEvent.click(option());
    await userEvent.click(confirm());

    await waitFor(() => expect(onClose).toHaveBeenCalled());
    expect(sent()).toEqual({ path: { id: 7 }, query: { roleHandling: undefined, userHandling } });
  });

  it('says how many are deleted and why the others are kept', async () => {
    mocks.impact.mockResolvedValue(userImpact());
    open();

    await userEvent.click(await screen.findByRole('radio', { name: /Delete the users/ }));

    expect(screen.getByText(/2 accounts will be deleted/)).toBeInTheDocument();
    expect(screen.getByText(/2 users are kept: they have running machine sessions/)).toBeInTheDocument();
    expect(screen.getByRole('alert')).toHaveTextContent('Kept users are disconnected');
    expect(screen.getByRole('alert')).toHaveTextContent('get an email');
  });

  it('says so when none of the accounts can be deleted', async () => {
    mocks.impact.mockResolvedValue(userImpact({ deletableUserCount: 0, emailConfigured: false }));
    open();

    await userEvent.click(await screen.findByRole('radio', { name: /Delete the users/ }));

    expect(screen.getByRole('alert')).toHaveTextContent('No account will be deleted.');
    expect(screen.getByRole('alert')).toHaveTextContent('has to set their passwords');
  });

  it.each([
    [false, true],
    [true, true],
    [false, false],
  ])('warns about the own account and missing email only when it applies (%s, %s)', async (own, emailConfigured) => {
    mocks.impact.mockResolvedValue(userImpact({ ownAccountLinked: own, emailConfigured }));
    open();

    await screen.findByText(/^4 users sign in/);
    expect(screen.queryByText(/^Your own account signs in/) !== null).toBe(own);
    expect(screen.queryByText(/^Email is not set up/) !== null).toBe(!emailConfigured);
  });

  it.each([
    ['of all users when they are kept', keepUsers, 3],
    ['that remain after deleting the users', deleteUsers, 1],
  ])('asks about the roles %s', async (_name, option, holders) => {
    mocks.impact.mockResolvedValue(
      userImpact({
        affectedUserCount: 3,
        hasRoleAssignments: true,
        afterUserDeletion: { affectedUserCount: 1, deleteRolesRefusal: null },
      }),
    );
    open();

    await screen.findByText(/^4 users sign in/);
    expect(screen.queryByText(/roles from this provider\./)).toBeNull();
    await userEvent.click(option());
    expect(screen.getByText(new RegExp(`^${holders} users? holds? roles from this provider`))).toBeInTheDocument();
    expect(confirm()).toBeDisabled();
    await userEvent.click(remove());
    await userEvent.click(confirm());

    await waitFor(() => expect(mocks.mutateAsync).toHaveBeenCalled());
    expect(sent().query).toEqual({ roleHandling: 'delete', userHandling: holders === 3 ? 'keep' : 'delete' });
  });

  it.each([
    [
      'kept users with email',
      { keptUsers: 3, emailSent: true },
      '3 users were kept. Kept users get an email with a link to set a password, unless their account is disabled.',
    ],
    [
      'kept users without email',
      { keptUsers: 1 },
      '1 user was kept. No email was sent: set the passwords of kept users by hand.',
    ],
    ['deleted users', { deletedUsers: 2 }, '2 accounts were deleted.'],
    [
      'users kept despite the deletion',
      { deletedUsers: 1, keptUsers: 1, keptReasons: { ...NONE_KEPT, activeSession: 1 }, emailSent: true },
      '1 account was deleted. 1 user is kept: they have a running machine session. ' +
        'Kept users get an email with a link to set a password, unless their account is disabled.',
    ],
  ])('reports what happened: %s', async (_name, result, text) => {
    mocks.impact.mockResolvedValue(userImpact());
    mocks.mutateAsync.mockResolvedValue(deletion(result));
    open();

    await userEvent.click(await screen.findByRole('radio', { name: /Keep the users/ }));
    await userEvent.click(confirm());

    await waitFor(() => expect(mocks.success).toHaveBeenCalled());
    expect(toast()).toBe(text);
  });

  it('keeps the choice about the users when only roles appeared meanwhile', async () => {
    mocks.impact
      .mockResolvedValueOnce(userImpact())
      .mockResolvedValue(userImpact({ affectedUserCount: 1, hasRoleAssignments: true }));
    mocks.mutateAsync.mockRejectedValueOnce(failure('SSO_ROLE_HANDLING_REQUIRED', 409));
    open();

    await userEvent.click(await screen.findByRole('radio', { name: /Keep the users/ }));
    await userEvent.click(confirm());

    expect(await screen.findByText(/received roles from this provider in the meantime/)).toBeInTheDocument();
    expect(keepUsers()).toBeChecked();
    expect(confirm()).toBeDisabled();
  });

  it('asks again when users were linked meanwhile', async () => {
    mocks.impact.mockResolvedValueOnce(impact(0)).mockResolvedValue(userImpact());
    mocks.mutateAsync.mockRejectedValueOnce(failure('SSO_USER_HANDLING_REQUIRED', 409));
    open();

    await waitFor(() => expect(confirm()).toBeEnabled());
    await userEvent.click(confirm());

    expect(await screen.findByText(/users of this provider changed in the meantime/)).toBeInTheDocument();
    expect(keepUsers()).not.toBeChecked();
    expect(confirm()).toBeDisabled();
  });

  it('shows only the reason when the own account would be locked out by now', async () => {
    mocks.impact
      .mockResolvedValueOnce(userImpact({ ownAccountLinked: true }))
      .mockResolvedValue(userImpact({ ownAccountLinked: true, emailConfigured: false }));
    mocks.mutateAsync.mockRejectedValueOnce(failure('SSO_SELF_LOCKOUT', 409));
    open();

    await userEvent.click(await screen.findByRole('radio', { name: /Keep the users/ }));
    await userEvent.click(confirm());

    expect(await screen.findByRole('alert')).toHaveTextContent('you would lock yourself out');
    expect(screen.queryByText(/Please choose again/)).toBeNull();
    expect(screen.queryByRole('radio')).toBeNull();
  });

  it('does not offer deleting the users without the right to delete users', async () => {
    mocks.impact.mockResolvedValue(userImpact({ mayDeleteUsers: false }));
    open();

    await screen.findByText(/^4 users sign in/);
    expect(deleteUsers()).toBeDisabled();
    expect(keepUsers()).toBeEnabled();
  });

  it('refuses when the own account would be locked out', async () => {
    mocks.impact.mockResolvedValue(userImpact({ ownAccountLinked: true, emailConfigured: false }));
    open();

    expect(await screen.findByRole('alert')).toHaveTextContent('email is not set up');
    expect(screen.queryByRole('radio')).toBeNull();
    expect(confirm()).toBeDisabled();
  });

  it('asks in German', async () => {
    useTranslationState.setState({ language: 'de' });
    open();

    expect(await screen.findByText(/^3 Benutzer haben Rollen/)).toBeInTheDocument();
    expect(screen.getByRole('radio', { name: /Als manuelle Rollen behalten/ })).toBeInTheDocument();
  });
});
