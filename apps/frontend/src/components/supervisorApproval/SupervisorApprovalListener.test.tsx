import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { beforeEach, expect, it, vi } from 'vitest';
import { SupervisorApprovalListener } from './SupervisorApprovalListener';

const state = vi.hoisted(() => ({
  approve: vi.fn(),
  pending: [] as object[],
  toast: { success: vi.fn(), error: vi.fn(), apiError: vi.fn() },
}));
vi.mock('../../hooks/useAuth', () => ({ useAuth: () => ({ user: { id: 1 } }) }));
vi.mock('../../hooks/useNetworkRestriction', () => ({
  useNetworkRestriction: () => ({ isRestricted: () => false }),
}));
vi.mock('../../utils/live-updates', () => ({ useLiveUpdates: () => undefined }));
vi.mock('../toastProvider', () => ({ useToastMessage: () => state.toast }));
vi.mock('@tanstack/react-query', () => ({ useQueryClient: () => ({ invalidateQueries: vi.fn() }) }));
vi.mock('@attraccess/react-query-client', () => ({
  useGetNetworkRestrictionStatusKey: 'network-status',
  useGetOneResourceById: () => ({ data: { id: 7, name: 'Saw' } }),
  useSupervisionListPendingRequests: () => ({ data: state.pending }),
  useSupervisionApproveRequest: () => ({ mutate: state.approve, isPending: false }),
  useSupervisionRejectRequest: () => ({ mutate: vi.fn(), isPending: false }),
}));

beforeEach(() => {
  vi.clearAllMocks();
  const expiresAt = new Date(Date.now() + 30_000).toISOString();
  state.pending = [{ id: 'r1', resourceId: 7, requesterUserId: 5, requesterUsername: 'bob', expiresAt }];
});

it.each([
  [
    'names the device that kept the approved session from starting',
    { code: 'DEVICE_ACTION_FAILED', failureKind: 'acknowledgement-timeout', deviceName: 'Saw plug' },
    {
      title: 'Session not started',
      description: 'The device “Saw plug” did not confirm in time, so the session was not started.',
    },
  ],
  [
    'shows its general text for any other error',
    { message: 'Request not found' },
    { title: 'Could not approve', description: 'The request may have expired. Please try again.' },
  ],
])('%s', async (_name, body, text) => {
  state.approve.mockImplementation((_variables, { onError }) => onError({ status: 503, body }));
  render(<SupervisorApprovalListener />);
  fireEvent.click(await screen.findByRole('button', { name: 'Approve' }));

  expect(state.toast.error).toHaveBeenCalledExactlyOnceWith(text);
  expect(state.toast.apiError).not.toHaveBeenCalled();
  await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
});
