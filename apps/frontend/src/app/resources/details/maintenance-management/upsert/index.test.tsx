// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { useState } from 'react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { afterEach, expect, it, vi } from 'vitest';
import { useDateTimePreferences, useTranslationState } from '@attraccess/plugins-frontend-ui';
import { ResourceMaintenanceUpsertModal } from './index';

const { create, clock, mutation, toastError } = vi.hoisted(() => ({
  create: vi.fn(),
  clock: { now: '2026-11-23T16:45:37Z' },
  mutation: {
    error: null as Error | null,
    options: undefined as undefined | { onError: (error: Error) => void },
  },
  toastError: vi.fn(),
}));
vi.mock('../../../../../components/toastProvider', () => ({ useToastMessage: () => ({ error: toastError }) }));
vi.mock('@attraccess/react-query-client', () => ({
  // Like the real one: the error belongs to the mounted form.
  useCreateMaintenance: (_key: unknown, options: { onError: (error: Error) => void }) => {
    mutation.options = options;
    const [error, setError] = useState<Error | null>(null);
    return {
      mutate: (variables: unknown, callbacks: { onSuccess: () => void; onSettled: () => void }) => {
        create(variables, callbacks);
        setError(mutation.error);
      },
      isPending: false,
      error,
    };
  },
  useFindMaintenancesKey: 'maintenances',
}));
vi.mock('../../../../../hooks/useNow', () => ({ useNow: () => useState(new Date(clock.now))[0] }));
afterEach(() => {
  cleanup();
  create.mockReset();
  toastError.mockReset();
  clock.now = '2026-11-23T16:45:37Z';
  mutation.error = null;
  useDateTimePreferences.setState({ dateTimeLocale: null });
});
/** Ends the running request, as an answer that leaves the drawer open does. */
const settle = () => act(() => create.mock.lastCall?.[1].onSettled());

it('blocks incomplete start and enabled end segments until completed or the end is disabled', async () => {
  useTranslationState.setState({ language: 'en' });
  useDateTimePreferences.setState({ dateTimeLocale: 'en-GB' });
  const user = userEvent.setup();
  const client = new QueryClient();
  render(
    <QueryClientProvider client={client}>
      <ResourceMaintenanceUpsertModal resourceId={7}>
        {(open) => <button onClick={open}>Schedule</button>}
      </ResourceMaintenanceUpsertModal>
    </QueryClientProvider>,
  );
  await user.click(screen.getByRole('button', { name: 'Schedule' }));
  const save = await screen.findByRole('button', { name: 'Save' });
  expect(screen.getByRole('group', { name: 'Start time' })).toBeVisible();
  await user.click(screen.getByRole('spinbutton', { name: /day/i }));
  await user.keyboard('{Backspace}{Backspace}');
  const form = screen.getByRole('group', { name: 'Start time' }).closest('form');
  if (!form) throw new Error('Maintenance fields must be inside the form');
  const submit = new Event('submit', { bubbles: true, cancelable: true });
  fireEvent(form, submit);
  expect(submit.defaultPrevented).toBe(true);
  await user.click(save);
  expect(create).not.toHaveBeenCalled();
  expect(screen.getByText('Complete the date and time.')).toBeVisible();
  await user.click(screen.getByRole('spinbutton', { name: /day/i }));
  await user.keyboard('23');
  await user.click(save);
  expect(create).toHaveBeenCalledTimes(1);
  settle();
  create.mockClear();
  await user.click(screen.getByRole('switch', { name: 'Expected end known?' }));
  expect(screen.getByRole('group', { name: 'Expected end' })).toBeVisible();
  await user.click(screen.getAllByRole('spinbutton', { name: /day/i })[1]);
  await user.keyboard('{Backspace}{Backspace}');
  await user.click(save);
  expect(create).not.toHaveBeenCalled();
  expect(screen.getByText('Complete the date and time.')).toBeVisible();
  await user.click(screen.getAllByRole('spinbutton', { name: /day/i })[1]);
  await user.keyboard('24');
  await user.click(save);
  expect(create).toHaveBeenCalledTimes(1);
  settle();
  create.mockClear();
  await user.click(screen.getAllByRole('spinbutton', { name: /day/i })[1]);
  await user.keyboard('{Backspace}{Backspace}');
  await user.click(screen.getByRole('switch', { name: 'Expected end known?' }));
  await user.click(save);
  expect(create).toHaveBeenCalledWith(
    expect.objectContaining({ body: expect.objectContaining({ endTime: undefined }) }),
    expect.anything(),
  );
  client.clear();
});
it('edits maintenance time segments and retains the absolute instant across formatting changes', async () => {
  useTranslationState.setState({ language: 'en' });
  useDateTimePreferences.setState({ dateTimeLocale: 'en-GB' });
  const user = userEvent.setup();
  const client = new QueryClient();
  render(
    <QueryClientProvider client={client}>
      <ResourceMaintenanceUpsertModal resourceId={7}>
        {(open) => <button onClick={open}>Schedule</button>}
      </ResourceMaintenanceUpsertModal>
    </QueryClientProvider>,
  );
  await user.click(screen.getByRole('button', { name: 'Schedule' }));
  await user.click(await screen.findByRole('spinbutton', { name: /minute/i }));
  await user.keyboard('{ArrowUp}');
  act(() => useDateTimePreferences.setState({ dateTimeLocale: 'en-US' }));
  await user.click(screen.getByRole('button', { name: 'Save' }));
  expect(create.mock.calls[0][0]).toEqual({
    path: { resourceId: 7 },
    body: { startTime: '2026-11-23T16:46:37.000Z', endTime: undefined, reason: '' },
  });
  client.clear();
});

it.each(['a save', 'closing without saving', 'a failed save'])(
  'opens fresh at the current time after %s',
  async (how) => {
    useTranslationState.setState({ language: 'en' });
    const user = userEvent.setup();
    render(
      <QueryClientProvider client={new QueryClient()}>
        <ResourceMaintenanceUpsertModal resourceId={7}>
          {(open) => <button onClick={open}>Schedule</button>}
        </ResourceMaintenanceUpsertModal>
      </QueryClientProvider>,
    );
    await user.click(screen.getByRole('button', { name: 'Schedule' }));
    await user.type(await screen.findByRole('textbox'), 'Broken belt');
    await user.click(screen.getByRole('switch', { name: 'Expected end known?' }));
    if (how !== 'closing without saving') {
      mutation.error = how === 'a failed save' ? new Error('Overlaps') : null;
      await user.click(screen.getByRole('button', { name: 'Save' }));
      act(() => {
        if (how === 'a save') create.mock.lastCall?.[1].onSuccess();
        create.mock.lastCall?.[1].onSettled();
      });
    }
    if (how === 'a failed save') {
      expect(screen.getByRole('textbox')).toHaveValue('Broken belt');
      expect(screen.getByText('Overlaps')).toBeVisible();
    }
    if (how !== 'a save') await user.keyboard('{Escape}');
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());

    clock.now = '2026-11-23T18:00:00Z';
    create.mockClear();
    await user.click(screen.getByRole('button', { name: 'Schedule' }));
    expect(await screen.findByRole('textbox')).toHaveValue('');
    expect(screen.getByRole('switch', { name: 'Expected end known?' })).not.toBeChecked();
    expect(screen.queryByText('Overlaps')).toBeNull();
    await user.click(screen.getByRole('button', { name: 'Save' }));
    expect(create.mock.calls[0][0].body).toEqual({
      startTime: '2026-11-23T18:00:00.000Z',
      endTime: undefined,
      reason: '',
    });
  },
);

it('creates one maintenance for a double Enter', async () => {
  useTranslationState.setState({ language: 'en' });
  render(
    <QueryClientProvider client={new QueryClient()}>
      <ResourceMaintenanceUpsertModal resourceId={7}>
        {(open) => <button onClick={open}>Schedule</button>}
      </ResourceMaintenanceUpsertModal>
    </QueryClientProvider>,
  );
  fireEvent.click(screen.getByRole('button', { name: 'Schedule' }));
  const form = (await screen.findByRole('textbox')).closest('form') as HTMLFormElement;
  expect(fireEvent.submit(form)).toBe(false);
  expect(fireEvent.submit(form)).toBe(false);
  expect(create).toHaveBeenCalledOnce();
});

it('tells about a failed save in a toast only once the drawer is closed', async () => {
  useTranslationState.setState({ language: 'en' });
  const user = userEvent.setup();
  render(
    <QueryClientProvider client={new QueryClient()}>
      <ResourceMaintenanceUpsertModal resourceId={7}>
        {(open) => <button onClick={open}>Schedule</button>}
      </ResourceMaintenanceUpsertModal>
    </QueryClientProvider>,
  );
  await user.click(screen.getByRole('button', { name: 'Schedule' }));
  await user.click(await screen.findByRole('button', { name: 'Save' }));
  const { onError } = mutation.options ?? { onError: () => undefined };
  act(() => onError(new Error('Overlaps')));
  expect(toastError).not.toHaveBeenCalled();
  await user.keyboard('{Escape}');
  await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
  act(() => onError(new Error('Overlaps')));
  expect(toastError).toHaveBeenCalledWith({ title: 'Error adding maintenance period', description: 'Overlaps' });
});
