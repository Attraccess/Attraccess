// @vitest-environment jsdom
import { cleanup, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { useTranslationState } from '@attraccess/plugins-frontend-ui';
import { ApiError } from '@attraccess/react-query-client';
import { RequestsSection } from './requests-section';

const { state, toast, resolve } = vi.hoisted(() => ({
  state: { failure: null as Error | null },
  resolve: vi.fn(),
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
    mutate: resolve,
    mutateAsync: async (variables: unknown) => {
      resolve(variables);
      if (!state.failure) return;
      options.onError(state.failure);
      throw state.failure;
    },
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

function renderSection() {
  render(
    <QueryClientProvider client={queryClient}>
      <RequestsSection resourceId={7} />
    </QueryClientProvider>,
  );
}

async function dismiss(failure: Error | null) {
  state.failure = failure;
  renderSection();
  await userEvent.click(screen.getByRole('button', { name: 'Dismiss' }));
  await userEvent.click(within(await screen.findByRole('alertdialog')).getByRole('button', { name: 'Dismiss' }));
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

it('asks first, naming the report and its reporter, and calls nothing before the confirmation', async () => {
  state.failure = null;
  renderSection();
  await userEvent.click(screen.getByRole('button', { name: 'Dismiss' }));
  const dialog = await screen.findByRole('alertdialog');
  expect(dialog).toHaveTextContent('Dismiss request?');
  expect(dialog).toHaveTextContent('The report “Blade is dull” by a user will be closed without starting maintenance.');
  expect(resolve).not.toHaveBeenCalled();
});

it('does nothing when the confirmation is cancelled', async () => {
  state.failure = null;
  renderSection();
  await userEvent.click(screen.getByRole('button', { name: 'Dismiss' }));
  await userEvent.click(within(await screen.findByRole('alertdialog')).getByRole('button', { name: 'Cancel' }));
  await waitFor(() => expect(screen.queryByRole('alertdialog')).toBeNull());
  expect(resolve).not.toHaveBeenCalled();
});

it('dismisses exactly once after the confirmation', async () => {
  await dismiss(null);
  expect(resolve).toHaveBeenCalledTimes(1);
  expect(resolve).toHaveBeenCalledWith({ path: { resourceId: 7, requestId: 4 }, body: { action: 'dismiss' } });
  await waitFor(() => expect(screen.queryByRole('alertdialog')).toBeNull());
});

it('keeps the dialog open after a failed dismissal so it can be retried', async () => {
  await dismiss(new TypeError('Failed to fetch'));
  expect(screen.getByRole('alertdialog')).toBeTruthy();
});

it('starts maintenance on the first click', async () => {
  state.failure = null;
  renderSection();
  await userEvent.click(screen.getByRole('button', { name: 'Start maintenance' }));
  expect(resolve).toHaveBeenCalledWith({ path: { resourceId: 7, requestId: 4 }, body: { action: 'convert' } });
});
