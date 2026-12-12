// @vitest-environment jsdom
import { cleanup, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { useTranslationState } from '@attraccess/plugins-frontend-ui';
import { MarkDoneModal } from './index';

const { finish, state } = vi.hoisted(() => ({
  finish: vi.fn(),
  state: { error: null as Error | null, onSuccess: () => undefined as void },
}));
vi.mock('@attraccess/react-query-client', () => ({
  useFinishMaintenance: (_: unknown, options: { onSuccess: () => void }) => {
    state.onSuccess = options.onSuccess;
    return { mutate: finish, isPending: false, error: state.error, reset: vi.fn() };
  },
  useFindMaintenancesKey: 'maintenances',
}));

beforeEach(() => useTranslationState.setState({ language: 'en' }));
afterEach(() => {
  cleanup();
  finish.mockReset();
  state.error = null;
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
  finish.mockImplementation(() => state.onSuccess());
  const user = await openDialog();
  expect(screen.queryByRole('textbox')).toBeNull();
  await user.click(screen.getByRole('button', { name: 'Mark as done' }));
  expect(finish).toHaveBeenCalledExactlyOnceWith({ path: { resourceId: 7, maintenanceId: 3 } });
  expect(screen.queryByRole('alertdialog')).toBeNull();
});

it('does nothing when cancelled', async () => {
  const user = await openDialog();
  await user.click(screen.getByRole('button', { name: 'Cancel' }));
  expect(finish).not.toHaveBeenCalled();
  expect(screen.queryByRole('alertdialog')).toBeNull();
});

it('stays open and shows why it failed', async () => {
  state.error = new Error('Maintenance is already finished');
  await openDialog();
  expect(screen.getByText('Maintenance is already finished')).toBeVisible();
});
