// @vitest-environment jsdom
import { cleanup, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { useTranslationState } from '@attraccess/plugins-frontend-ui';
import { ApiError } from '@attraccess/react-query-client';
import { MarkDoneModal } from './index';

const { finish, info, error, licenseRefusal } = vi.hoisted(() => ({
  finish: vi.fn(),
  info: vi.fn(),
  error: vi.fn(),
  licenseRefusal: vi.fn(),
}));
vi.mock('../../../../../components/toastProvider', () => ({
  useToastMessage: () => ({ info, error, licenseRefusal }),
}));
vi.mock('@attraccess/react-query-client', async (importOriginal) => ({
  ApiError: (await importOriginal<typeof import('@attraccess/react-query-client')>()).ApiError,
  useFinishMaintenance: () => ({ mutateAsync: finish }),
  useFindMaintenancesKey: 'maintenances',
}));

beforeEach(() => useTranslationState.setState({ language: 'en' }));
afterEach(() => {
  cleanup();
  vi.resetAllMocks();
});

async function openDialog() {
  const user = userEvent.setup();
  render(
    <QueryClientProvider client={new QueryClient()}>
      <MarkDoneModal resourceId={7} maintenanceId={3}>
        {(open) => <button onClick={open}>Finish</button>}
      </MarkDoneModal>
    </QueryClientProvider>,
  );
  await user.click(screen.getByRole('button', { name: 'Finish' }));
  await screen.findByRole('alertdialog');
  return user;
}

it('asks once, without a notes field, and closes when the maintenance is finished', async () => {
  finish.mockResolvedValue(undefined);
  const user = await openDialog();
  expect(screen.queryByRole('textbox')).toBeNull();
  await user.click(screen.getByRole('button', { name: 'Mark as done' }));
  expect(finish).toHaveBeenCalledExactlyOnceWith({ path: { resourceId: 7, maintenanceId: 3 } });
  await waitFor(() => expect(screen.queryByRole('alertdialog')).toBeNull());
  expect(error).not.toHaveBeenCalled();
});

it('does nothing when cancelled', async () => {
  const user = await openDialog();
  await user.click(screen.getByRole('button', { name: 'Cancel' }));
  expect(finish).not.toHaveBeenCalled();
  expect(screen.queryByRole('alertdialog')).toBeNull();
});

/** A refusal as the real client throws it: the server's text is only in the body. */
const refusal = (status: number, message: string) =>
  new ApiError(
    { method: 'POST', url: '/finish' },
    { url: '/finish', ok: false, status, statusText: '', body: { message } },
    'Bad Request',
  );

it('closes and says so when somebody else finished the maintenance first', async () => {
  finish.mockRejectedValue(refusal(400, 'Maintenance is already finished'));
  const user = await openDialog();
  await user.click(screen.getByRole('button', { name: 'Mark as done' }));
  await waitFor(() => expect(screen.queryByRole('alertdialog')).toBeNull());
  expect(info).toHaveBeenCalledExactlyOnceWith({
    title: 'Already finished',
    description: 'Somebody else finished the maintenance.',
  });
});

it.each([
  ['the server cannot be reached', new TypeError('Failed to fetch'), /server cannot be reached/],
  ['the server fails', refusal(500, 'Internal server error'), /could not be finished/],
])('stays open and explains it when %s', async (_case, failure, text) => {
  finish.mockRejectedValue(failure);
  const user = await openDialog();
  await user.click(screen.getByRole('button', { name: 'Mark as done' }));
  await waitFor(() =>
    expect(error).toHaveBeenCalledExactlyOnceWith({
      title: 'Maintenance not finished',
      description: expect.stringMatching(text),
    }),
  );
  expect(screen.getByRole('alertdialog')).toBeVisible();
  expect(info).not.toHaveBeenCalled();
});

it('leaves the explanation of a missing license module to its own message', async () => {
  licenseRefusal.mockReturnValue(true);
  finish.mockRejectedValue(refusal(403, 'License module missing'));
  const user = await openDialog();
  await user.click(screen.getByRole('button', { name: 'Mark as done' }));
  await waitFor(() => expect(licenseRefusal).toHaveBeenCalledOnce());
  expect(error).not.toHaveBeenCalled();
});
