import '@testing-library/jest-dom/vitest';
import { cleanup, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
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
const onClose = vi.fn();
const open = () =>
  render(
    <QueryClientProvider client={new QueryClient()}>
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
    mocks.mutateAsync.mockReset().mockResolvedValue(undefined);
    mocks.success.mockReset();
    mocks.warning.mockReset();
    mocks.error.mockReset();
    onClose.mockReset();
  });
  afterEach(() => {
    cleanup();
    useTranslationState.setState({ language: 'en' });
  });

  it('shows the count, preselects nothing and deletes with the chosen handling', async () => {
    open();

    expect(await screen.findByText(/^3 users hold roles from this provider/)).toBeInTheDocument();
    expect(keep()).not.toBeChecked();
    expect(remove()).not.toBeChecked();
    expect(confirm()).toBeDisabled();

    await userEvent.click(remove());
    await userEvent.click(confirm());

    await waitFor(() => expect(onClose).toHaveBeenCalled());
    expect(sent()).toEqual({ path: { id: 7 }, query: { roleHandling: 'delete' } });
    expect(mocks.success).toHaveBeenCalled();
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

  it('disables "delete roles" with the reason', async () => {
    mocks.impact.mockResolvedValue(impact(1, { deleteRolesRefusal: 'MISSING_ROLE_MANAGEMENT' }));
    open();

    expect(await screen.findByText(/^1 user holds roles/)).toBeInTheDocument();
    expect(remove()).toBeDisabled();
    expect(keep()).toBeEnabled();
    const reason = screen.getByText(/needs the permission to manage role assignments/);
    // readable outside the dimmed option, and still announced with it
    expect(remove()).not.toContainElement(reason);
    expect(remove()).toHaveAccessibleDescription(expect.stringContaining('manage role assignments'));
  });

  it('reloads and offers the choice when roles appeared meanwhile', async () => {
    mocks.impact.mockResolvedValueOnce(impact(0)).mockResolvedValue(impact(2));
    mocks.mutateAsync.mockRejectedValueOnce(Object.assign(new Error('Conflict'), { status: 409 }));
    open();

    await waitFor(() => expect(confirm()).toBeEnabled());
    await userEvent.click(confirm());

    expect(await screen.findByText(/^2 users/)).toBeInTheDocument();
    expect(screen.getByText(/in the meantime/)).toBeInTheDocument();
    expect(confirm()).toBeDisabled();
    expect(onClose).not.toHaveBeenCalled();
    expect(mocks.error).not.toHaveBeenCalled();
  });

  it.each(['loading the number', 'deleting'])('closes when %s finds the provider already deleted', async (when) => {
    const gone = Object.assign(new Error('Not Found'), { status: 404 });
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

  it('asks in German', async () => {
    useTranslationState.setState({ language: 'de' });
    open();

    expect(await screen.findByText(/^3 Benutzer haben Rollen/)).toBeInTheDocument();
    expect(screen.getByRole('radio', { name: /Als manuelle Rollen behalten/ })).toBeInTheDocument();
  });
});
