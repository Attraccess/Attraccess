import '@testing-library/jest-dom/vitest';
import { cleanup, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  type ProjectInvitation,
  useCancelProjectInvitation,
  useListProjectInvitations,
  useResendProjectInvitation,
} from '@attraccess/react-query-client';
import { TeamPendingInvitesCard } from './TeamPendingInvitesCard';

vi.mock('@attraccess/react-query-client', () => ({
  UseListProjectInvitationsKeyFn: () => ['project-invitations'],
  useListProjectInvitations: vi.fn(),
  useCancelProjectInvitation: vi.fn(),
  useResendProjectInvitation: vi.fn(),
}));
vi.mock('@attraccess/plugins-frontend-ui', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@attraccess/plugins-frontend-ui')>()),
  useTranslations: () => ({
    t: (key: string, params?: Record<string, unknown>) => (params ? `${key} ${JSON.stringify(params)}` : key),
    tExists: () => false,
  }),
}));
vi.mock('@tanstack/react-query', () => ({ useQueryClient: () => ({ invalidateQueries: vi.fn() }) }));
const toast = vi.hoisted(() => ({ success: vi.fn(), error: vi.fn(), apiError: vi.fn() }));
vi.mock('../../../../../components/toastProvider', () => ({ useToastMessage: () => toast }));

const PROJECT_ID = 7;
const invitation = {
  id: 42,
  status: 'pending',
  requestedRole: 'member',
  createdAt: '2026-12-01T10:00:00.000Z',
  invitedUser: { id: 3, username: 'ada' },
} as unknown as ProjectInvitation;

const cancel = vi.fn();
const resend = vi.fn();

beforeEach(() => {
  vi.clearAllMocks();
  cancel.mockResolvedValue(undefined);
  vi.mocked(useListProjectInvitations).mockReturnValue({
    data: [invitation],
    isLoading: false,
  } as unknown as ReturnType<typeof useListProjectInvitations>);
  vi.mocked(useCancelProjectInvitation).mockReturnValue({
    mutateAsync: cancel,
  } as unknown as ReturnType<typeof useCancelProjectInvitation>);
  vi.mocked(useResendProjectInvitation).mockReturnValue({
    mutate: resend,
  } as unknown as ReturnType<typeof useResendProjectInvitation>);
});
afterEach(cleanup);

async function openCancelDialog() {
  render(<TeamPendingInvitesCard projectId={PROJECT_ID} isOwner />);
  await userEvent.click(screen.getByRole('button', { name: 'actions.cancelInvitation' }));
  return screen.findByRole('alertdialog', { name: 'cancelInvitationConfirm.title' });
}

describe('TeamPendingInvitesCard: cancelling an invitation', () => {
  it('asks first, names the invitee, and cancels only after confirming', async () => {
    const dialog = await openCancelDialog();
    expect(dialog).toHaveTextContent('cancelInvitationConfirm.message {"name":"ada"}');
    expect(cancel).not.toHaveBeenCalled();

    const buttons = Array.from(dialog.querySelectorAll('button'));
    const confirm = buttons.find((b) => b.textContent?.includes('actions.cancelInvitation')) as HTMLElement;
    await userEvent.click(confirm);

    expect(cancel).toHaveBeenCalledWith({ path: { id: PROJECT_ID, invitationId: invitation.id } });
    await waitFor(() => expect(screen.queryByRole('alertdialog')).toBeNull());
  });

  it('keeps the invitation when the dialog is dismissed', async () => {
    await openCancelDialog();
    await userEvent.click(screen.getByRole('button', { name: 'cancelInvitationConfirm.keep' }));

    await waitFor(() => expect(screen.queryByRole('alertdialog')).toBeNull());
    expect(cancel).not.toHaveBeenCalled();
  });

  it('keeps the dialog open when cancelling fails', async () => {
    cancel.mockRejectedValue(new Error('boom'));
    const dialog = await openCancelDialog();
    const buttons = Array.from(dialog.querySelectorAll('button'));
    await userEvent.click(buttons.find((b) => b.textContent?.includes('actions.cancelInvitation')) as HTMLElement);

    await waitFor(() => expect(cancel).toHaveBeenCalled());
    expect(screen.getByRole('alertdialog', { name: 'cancelInvitationConfirm.title' })).toBeInTheDocument();
  });
});

describe('TeamPendingInvitesCard: resending an invitation', () => {
  it('resends it and shows a refusal as a toast', async () => {
    render(<TeamPendingInvitesCard projectId={PROJECT_ID} isOwner />);
    await userEvent.click(screen.getByRole('button', { name: 'actions.resend' }));
    expect(resend).toHaveBeenCalledWith({ path: { id: PROJECT_ID, invitationId: invitation.id } });

    const options = vi.mocked(useResendProjectInvitation).mock.calls[0][1] as unknown as {
      onError: (error: unknown) => void;
    };
    const refusal = new Error('Too Many Requests');
    options.onError(refusal);
    expect(toast.apiError).toHaveBeenCalledWith(expect.objectContaining({ error: refusal }));
  });
});
