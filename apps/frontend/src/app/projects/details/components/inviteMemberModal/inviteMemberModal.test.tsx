import { render } from '@testing-library/react';
import { expect, it, vi } from 'vitest';
import { useCreateProjectInvitation } from '@attraccess/react-query-client';
import { InviteProjectMemberModal } from './index';

vi.mock('@attraccess/react-query-client', () => ({
  UseListProjectInvitationsKeyFn: () => ['project-invitations'],
  UseListProjectMembersKeyFn: () => ['project-members'],
  ProjectMemberRole: { VIEWER: 'viewer' },
  useCreateProjectInvitation: vi.fn(() => ({ mutate: vi.fn(), isPending: false })),
}));
vi.mock('@attraccess/plugins-frontend-ui', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@attraccess/plugins-frontend-ui')>()),
  useTranslations: () => ({ t: (key: string) => key, tExists: () => false }),
}));
vi.mock('@tanstack/react-query', () => ({ useQueryClient: () => ({ invalidateQueries: vi.fn() }) }));
const toast = vi.hoisted(() => ({ success: vi.fn(), apiError: vi.fn() }));
vi.mock('../../../../../components/toastProvider', () => ({ useToastMessage: () => toast }));

it('shows a refused invitation as a toast', () => {
  render(<InviteProjectMemberModal projectId={7}>{() => null}</InviteProjectMemberModal>);
  const options = vi.mocked(useCreateProjectInvitation).mock.calls[0][1] as unknown as {
    onError: (error: unknown) => void;
  };
  const refusal = new Error('Too Many Requests');
  options.onError(refusal);
  expect(toast.apiError).toHaveBeenCalledWith(expect.objectContaining({ error: refusal, baseTranslationKey: 'api' }));
});
