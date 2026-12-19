// @vitest-environment jsdom
import { cleanup, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { useTranslationState } from '@attraccess/plugins-frontend-ui';
import { TeamMembersCard } from './TeamMembersCard';

const { state, toast, remove } = vi.hoisted(() => ({
  state: { failure: null as Error | null },
  toast: { success: vi.fn(), apiError: vi.fn() },
  remove: vi.fn(),
}));
vi.mock('../../../../../components/toastProvider', () => ({ useToastMessage: () => toast }));
vi.mock('@attraccess/react-query-client', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@attraccess/react-query-client')>()),
  UseListProjectMembersKeyFn: () => ['members'],
  useListProjectMembers: () => ({
    isLoading: false,
    data: {
      owner: { id: 1, username: 'olivia' },
      members: [{ id: 9, role: 'viewer', user: { id: 2, username: 'max', firstName: 'Max', lastName: 'Muster' } }],
    },
  }),
  useRemoveProjectMember: (_: unknown, options: { onSuccess: () => void; onError: (e: Error) => void }) => ({
    mutateAsync: async (variables: unknown) => {
      remove(variables);
      if (state.failure) {
        options.onError(state.failure);
        throw state.failure;
      }
      options.onSuccess();
    },
  }),
}));

beforeEach(() => {
  state.failure = null;
  useTranslationState.setState({ language: 'en' });
});
afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

const queryClient = new QueryClient();
const invalidate = vi.spyOn(queryClient, 'invalidateQueries');

async function openDialog(activatorName = 'Remove') {
  render(
    <QueryClientProvider client={queryClient}>
      <TeamMembersCard projectId={3} isOwner />
    </QueryClientProvider>,
  );
  await userEvent.click(screen.getByRole('button', { name: activatorName }));
  return within(await screen.findByRole('alertdialog'));
}

it('asks first, names the member and removes nobody before the confirmation', async () => {
  const dialog = await openDialog();
  expect(dialog.getByText('Remove member?')).toBeTruthy();
  expect(screen.getByRole('alertdialog')).toHaveTextContent('will lose access to this project.');
  expect(screen.getByRole('alertdialog')).toHaveTextContent('Max Muster');
  expect(remove).not.toHaveBeenCalled();
});

it('removes nobody when the confirmation is cancelled', async () => {
  const dialog = await openDialog();
  await userEvent.click(dialog.getByRole('button', { name: 'Cancel' }));
  await waitFor(() => expect(screen.queryByRole('alertdialog')).toBeNull());
  expect(remove).not.toHaveBeenCalled();
});

it('removes the member once after the confirmation and closes the dialog', async () => {
  const dialog = await openDialog();
  await userEvent.click(dialog.getByRole('button', { name: 'Remove' }));
  await waitFor(() => expect(screen.queryByRole('alertdialog')).toBeNull());
  expect(remove).toHaveBeenCalledTimes(1);
  expect(remove).toHaveBeenCalledWith({ path: { id: 3, memberId: 9 } });
  expect(toast.success).toHaveBeenCalledWith({ title: 'Member removed' });
  expect(invalidate).toHaveBeenCalledWith({ queryKey: ['members'] });
});

it('keeps the dialog open and reports the error when removing fails', async () => {
  state.failure = new Error('boom');
  const dialog = await openDialog();
  await userEvent.click(dialog.getByRole('button', { name: 'Remove' }));
  await waitFor(() => expect(toast.apiError).toHaveBeenCalledTimes(1));
  // Cancel is disabled while the removal runs, so it is enabled again once the rejection has settled.
  await waitFor(() => expect(dialog.getByRole('button', { name: 'Cancel' })).toBeEnabled());
  expect(screen.getByRole('alertdialog')).toBeTruthy();
  expect(toast.success).not.toHaveBeenCalled();
});

it('asks in German', async () => {
  useTranslationState.setState({ language: 'de' });
  const dialog = await openDialog('Entfernen');
  expect(dialog.getByText('Mitglied entfernen?')).toBeTruthy();
  expect(screen.getByRole('alertdialog')).toHaveTextContent('Max Muster verliert den Zugriff auf dieses Projekt.');
  expect(dialog.getByRole('button', { name: 'Entfernen' })).toBeTruthy();
  expect(remove).not.toHaveBeenCalled();
});
