import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { GroupDetailsForm } from './index';
const state = vi.hoisted(() => ({
  group: undefined as Record<string, unknown> | undefined,
  loading: false,
  error: undefined as Error | undefined,
  update: vi.fn(),
  remove: vi.fn(),
  invalidate: vi.fn(),
  success: vi.fn(),
  toastError: vi.fn(),
  callbacks: {} as Record<string, { onSuccess: () => void; onError: (error: Error) => void }>,
}));
vi.mock('@attraccess/react-query-client', () => ({
  useResourceIntroductionsGetPeopleKey: 'resourceIntroductions',
  useResourceGroupsGetOne: () => ({ data: state.group, isLoading: state.loading, error: state.error }),
  useResourceGroupsUpdateOne: (_mutationKey: unknown, callbacks: (typeof state.callbacks)[string]) => {
    state.callbacks.update = callbacks;
    return { mutateAsync: state.update };
  },
  useResourceGroupsDeleteOne: (_mutationKey: unknown, callbacks: (typeof state.callbacks)[string]) => {
    state.callbacks.remove = callbacks;
    return {
      mutateAsync: async (variables: unknown) => {
        try {
          await state.remove(variables);
        } catch (error) {
          state.callbacks.remove.onError(error as Error);
          throw error;
        }
        state.callbacks.remove.onSuccess();
      },
    };
  },
  UseResourceGroupsGetOneKeyFn: (input: unknown) => ['group', input],
  UseResourceGroupsGetManyKeyFn: () => ['groups'],
}));
vi.mock('@tanstack/react-query', () => ({ useQueryClient: () => ({ invalidateQueries: state.invalidate }) }));
vi.mock('../../../components/toastProvider', () => ({
  useToastMessage: () => ({ success: state.success, error: state.toastError }),
}));
beforeEach(() => {
  vi.clearAllMocks();
  state.group = {
    name: 'Workshop',
    description: 'Old description',
    isHidden: false,
    retrainingMaxAgeDays: 365,
    retrainingMaxInactivityDays: 90,
    retrainingBlocksAccess: true,
  };
  state.loading = false;
  state.error = undefined;
  state.update.mockResolvedValue(undefined);
});
afterEach(cleanup);
function mount() {
  return render(
    <MemoryRouter initialEntries={['/edit']}>
      <Routes>
        <Route path="/edit" element={<GroupDetailsForm groupId={7} />} />
        <Route path="/" element={<p>Resource list</p>} />
      </Routes>
    </MemoryRouter>,
  );
}
const savedRule = { retrainingMaxAgeDays: 365, retrainingMaxInactivityDays: 90, retrainingBlocksAccess: true };
it('shows the saved retraining rule and switches a trigger off when its field is emptied', async () => {
  mount();
  const age = screen.getByRole('spinbutton', { name: 'Retrain after (days since training)' });
  const inactivity = screen.getByRole('spinbutton', { name: 'Retrain after inactivity (days)' });
  const blocks = screen.getByRole('switch', { name: 'Block access until retrained' });
  expect(age).toHaveValue(365);
  expect(inactivity).toHaveValue(90);
  expect(blocks).toBeChecked();
  fireEvent.change(age, { target: { value: '' } });
  fireEvent.change(inactivity, { target: { value: '30' } });
  fireEvent.click(blocks);
  fireEvent.click(screen.getByRole('button', { name: 'Save Changes' }));
  await waitFor(() =>
    expect(state.update).toHaveBeenCalledWith({
      path: { id: 7 },
      body: expect.objectContaining({
        retrainingMaxAgeDays: null,
        retrainingMaxInactivityDays: 30,
        retrainingBlocksAccess: false,
      }),
    }),
  );
});
it('saves trimmed details and visibility, refreshes the group and reports errors', async () => {
  mount();
  const name = screen.getByRole('textbox', { name: /Group Name/ });
  expect(name).toHaveValue('Workshop');
  fireEvent.change(name, { target: { value: '   ' } });
  expect(screen.getByRole('button', { name: 'Save Changes' })).toBeDisabled();
  fireEvent.change(name, { target: { value: ' New workshop ' } });
  fireEvent.change(screen.getByPlaceholderText('Enter group description (optional)'), {
    target: { value: '  New description  ' },
  });
  fireEvent.click(screen.getByRole('switch', { name: /Hide from users/ }));
  fireEvent.click(screen.getByRole('button', { name: 'Save Changes' }));
  await waitFor(() =>
    expect(state.update).toHaveBeenCalledWith({
      path: { id: 7 },
      body: { name: 'New workshop', description: 'New description', isHidden: true, ...savedRule },
    }),
  );
  act(() => state.callbacks.update.onSuccess());
  expect(state.invalidate).toHaveBeenCalledWith({ queryKey: ['group', { path: { id: 7 } }] });
  expect(state.success).toHaveBeenCalledWith(expect.objectContaining({ title: 'Group updated successfully' }));
  act(() => state.callbacks.update.onError(new Error('Denied')));
  expect(state.toastError).toHaveBeenCalledWith(
    expect.objectContaining({ description: 'There was an error updating the group: Denied' }),
  );
  fireEvent.change(screen.getByPlaceholderText('Enter group description (optional)'), { target: { value: '  ' } });
  fireEvent.click(screen.getByRole('button', { name: 'Save Changes' }));
  expect(state.update).toHaveBeenLastCalledWith({
    path: { id: 7 },
    body: { name: 'New workshop', description: undefined, isHidden: true, ...savedRule },
  });
});
it('requires delete confirmation and navigates away after success', async () => {
  mount();
  fireEvent.click(screen.getByRole('button', { name: 'Delete Group' }));
  fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));
  expect(state.remove).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole('button', { name: 'Delete Group' }));
  // Deleting a group deletes its forms too, but keeps their submissions (ATT-796).
  expect(await screen.findByText(/Forms that apply to this group are deleted too/)).toBeInTheDocument();
  state.remove.mockRejectedValueOnce(new Error('In use'));
  fireEvent.click(await screen.findByRole('button', { name: 'Delete' }));
  expect(state.remove).toHaveBeenCalledWith({ path: { groupId: 7 } });
  await waitFor(() =>
    expect(state.toastError).toHaveBeenCalledWith(expect.objectContaining({ title: 'Failed to delete group' })),
  );
  fireEvent.click(screen.getByRole('button', { name: 'Delete' }));
  await waitFor(() => expect(state.invalidate).toHaveBeenCalledWith({ queryKey: ['groups'] }));
  expect(state.invalidate).toHaveBeenCalledWith({ queryKey: ['groups'] });
  expect(await screen.findByText('Resource list')).toBeInTheDocument();
});
it.each(['loading', 'error', 'missing'])('shows the %s state without editable fields', (kind) => {
  state.loading = kind === 'loading';
  state.error = kind === 'error' ? new Error('Offline') : undefined;
  if (kind === 'missing') state.group = undefined;
  mount();
  expect(screen.queryByRole('textbox')).toBeNull();
  expect(
    screen.getByText(kind === 'loading' ? 'Loading group details...' : 'Failed to load group'),
  ).toBeInTheDocument();
});
