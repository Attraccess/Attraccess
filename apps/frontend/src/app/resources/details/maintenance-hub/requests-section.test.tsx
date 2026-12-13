// @vitest-environment jsdom
import { cleanup, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { useTranslationState } from '@attraccess/plugins-frontend-ui';
import { ApiError } from '@attraccess/react-query-client';
import { RequestsSection } from './requests-section';

const { state, toast } = vi.hoisted(() => ({
  state: { failure: null as Error | null },
  toast: { info: vi.fn(), error: vi.fn(), licenseRefusal: vi.fn() },
}));
vi.mock('../../../../components/toastProvider', () => ({ useToastMessage: () => toast }));
vi.mock('@attraccess/react-query-client', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@attraccess/react-query-client')>()),
  useListMaintenanceRequestsKey: 'requests',
  useFindMaintenancesKey: 'maintenances',
  useListMaintenanceRequests: () => ({
    data: { data: [{ id: 4, reason: 'Blade is dull', createdAt: '2026-12-12T11:40:00Z', createdByUser: null }] },
  }),
  useResolveMaintenanceRequest: (_: unknown, options: { onError: (error: Error) => void }) => ({
    mutate: () => options.onError(state.failure as Error),
    isPending: false,
  }),
}));

const queryClient = new QueryClient();
const invalidate = vi.spyOn(queryClient, 'invalidateQueries');

beforeEach(() => useTranslationState.setState({ language: 'en' }));
afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

async function dismiss(failure: Error) {
  state.failure = failure;
  render(
    <QueryClientProvider client={queryClient}>
      <RequestsSection resourceId={7} />
    </QueryClientProvider>,
  );
  await userEvent.click(screen.getByRole('button', { name: 'Dismiss' }));
}

it('says that somebody else handled the report and refreshes the list', async () => {
  const response = { url: '/resolve', ok: false, status: 400, statusText: '', body: {} };
  await dismiss(new ApiError({ method: 'POST', url: '/resolve' }, response, 'Bad Request'));
  expect(toast.info).toHaveBeenCalledWith(expect.objectContaining({ title: 'Already handled' }));
  expect(invalidate).toHaveBeenCalledWith({ queryKey: ['requests'] });
  expect(invalidate).toHaveBeenCalledWith({ queryKey: ['maintenances'] });
});

it('says when the server cannot be reached', async () => {
  await dismiss(new TypeError('Failed to fetch'));
  expect(toast.error).toHaveBeenCalledWith(
    expect.objectContaining({ description: expect.stringContaining('cannot be reached') }),
  );
  expect(invalidate).not.toHaveBeenCalled();
});

it('leaves the explanation of a missing license module to its own message', async () => {
  toast.licenseRefusal.mockReturnValueOnce(true);
  await dismiss(new TypeError('License module missing'));
  expect(toast.error).not.toHaveBeenCalled();
  expect(toast.info).not.toHaveBeenCalled();
});
