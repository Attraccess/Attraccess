import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { ResourceFlowVariableScope as Scope } from '@attraccess/react-query-client';
import { VariablesModal } from './index';
import { failedQuery, retryingQuery } from '../../../../../test-utils/failedQuery';
import type { FlowOwner } from '../flowOwner';
const state = vi.hoisted(() => ({
  loading: false,
  list: undefined as object | undefined,
  rows: [] as { scope: string; key: string; valueType: string; value: unknown; updatedAt: string }[],
  upsert: vi.fn(),
  globalUpsert: vi.fn(),
  globalRemove: vi.fn(),
  globalUpsertOptions: {} as { onSuccess: () => void; onError: (error: unknown) => void },
  remove: vi.fn(),
  invalidate: vi.fn(),
  success: vi.fn(),
  error: vi.fn(),
  upsertOptions: {} as { onSuccess: () => void; onError: (error: unknown) => void },
  removeOptions: {} as { onSuccess: () => void; onError: (error: unknown) => void },
}));
vi.mock('@attraccess/plugins-frontend-ui', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@attraccess/plugins-frontend-ui')>()),
  ...(await (() => ({
    useTranslations: () => ({ t: (key: string) => key, tExists: () => true }),
    useDateTimeFormatter: () => (date: string) => date,
  }))()),
}));
vi.mock('@tanstack/react-query', () => ({ useQueryClient: () => ({ invalidateQueries: state.invalidate }) }));
vi.mock('../../../../../components/toastProvider', () => ({
  useToastMessage: () => ({ success: state.success, apiError: state.error }),
}));
vi.mock('@attraccess/react-query-client', async (importOriginal) => ({
  ...(await importOriginal<object>()),
  UseListResourceFlowVariablesKeyFn: ({ path }: { path: { resourceId: number; flowId: number } }) => [
    'resource-variables',
    path.resourceId,
    path.flowId,
  ],
  UseListGlobalFlowVariablesKeyFn: ({ path }: { path: { flowId: number } }) => ['global-variables', path.flowId],
  useListResourceFlowVariables: (request: unknown, _key: unknown, options: { enabled: boolean }) =>
    state.list ?? {
      data: options.enabled && !state.loading ? state.rows : undefined,
      isLoading: options.enabled && state.loading,
    },
  useListGlobalFlowVariables: (_request: unknown, _key: unknown, options: { enabled: boolean }) => ({
    data: options.enabled ? state.rows : undefined,
  }),
  useUpsertResourceFlowVariable: (_mutationKey: unknown, options: typeof state.upsertOptions) => {
    state.upsertOptions = options;
    return { mutate: state.upsert, isPending: false };
  },
  useUpsertGlobalFlowVariable: (_mutationKey: unknown, options: typeof state.upsertOptions) => {
    state.globalUpsertOptions = options;
    return { mutate: state.globalUpsert, isPending: false };
  },
  useDeleteResourceFlowVariable: (_mutationKey: unknown, options: typeof state.removeOptions) => {
    state.removeOptions = options;
    return { mutateAsync: state.remove };
  },
  useDeleteGlobalFlowVariable: () => ({ mutateAsync: state.globalRemove }),
}));
beforeEach(() => {
  vi.clearAllMocks();
  state.rows = [];
  state.loading = false;
  state.list = undefined;
});
afterEach(cleanup);
async function choose(scope: string) {
  await userEvent.click(screen.getByRole('button', { name: /table\.scope$/ }));
  await userEvent.click(await screen.findByRole('option', { name: scope }));
}
async function chooseAction(row: string, action: string) {
  await userEvent.click(screen.getByRole('button', { name: `Actions for ${row}` }));
  await userEvent.click(await screen.findByRole('menuitem', { name: action }));
}
async function open(owner: FlowOwner = { kind: 'resource', resourceId: 7, flowId: 3 }) {
  render(<VariablesModal owner={owner}>{(open) => <button onClick={open}>Variables</button>}</VariablesModal>);
  fireEvent.click(screen.getByText('Variables'));
  await screen.findByText('subtitle');
}
it('shows every scope at first, filters them by scope and truncates long previews', async () => {
  state.rows = [
    { scope: Scope.RESOURCE, key: 'description', valueType: 'string', value: 'A'.repeat(90), updatedAt: 'Today' },
    {
      scope: Scope.GLOBAL,
      key: 'configuration',
      valueType: 'object',
      value: { enabled: true },
      updatedAt: 'Yesterday',
    },
  ];
  await open();
  expect(screen.getByText('description')).toBeTruthy();
  expect(screen.getByText('configuration')).toBeTruthy();
  // The type is on the row itself, not only in the value's tooltip, so touch screens show it too.
  expect([...document.querySelectorAll('[data-cy="flow-variable-type"]')].map((type) => type.textContent)).toEqual([
    'editor.types.string',
    'editor.types.object',
  ]);
  await choose('tabs.resource');
  expect(screen.getByText('A'.repeat(77) + '…')).toBeTruthy();
  expect(screen.queryByText('configuration')).toBeNull();
  await choose('tabs.global');
  expect(screen.getByText('configuration')).toBeTruthy();
  expect(screen.getByText('{"enabled":true}')).toBeTruthy();
  expect(screen.queryByText('description')).toBeNull();
});
it('creates a variable through the real editor and refreshes its resource cache', async () => {
  await open();
  expect(screen.getByText('table.empty')).toBeTruthy();
  await choose('tabs.resource');
  fireEvent.click(screen.getByRole('button', { name: 'actions.add' }));
  fireEvent.change(screen.getByRole('textbox', { name: 'editor.key' }), { target: { value: ' greeting ' } });
  fireEvent.change(screen.getByRole('textbox', { name: 'editor.value' }), { target: { value: 'Hello' } });
  fireEvent.click(screen.getByRole('button', { name: 'actions.save' }));
  expect(state.upsert).toHaveBeenCalledWith({
    path: { resourceId: 7, flowId: 3, scope: Scope.RESOURCE, key: 'greeting' },
    body: { value: 'Hello' },
  });
  act(() => state.upsertOptions.onSuccess());
  expect(state.invalidate).toHaveBeenCalledWith({ queryKey: ['resource-variables', 7, 3] });
  expect(state.success).toHaveBeenCalledWith({ title: 'toast.saved.title' });
  expect(screen.queryByText('editor.createTitle')).toBeNull();
});
it('edits existing values without changing their key and reports save failures', async () => {
  state.rows = [{ scope: Scope.RESOURCE, key: 'greeting', valueType: 'string', value: 'Hello', updatedAt: 'Today' }];
  await open();
  await choose('tabs.resource');
  await chooseAction('greeting', 'actions.edit');
  expect(screen.getByRole('textbox', { name: 'editor.key' })).toBeDisabled();
  fireEvent.change(screen.getByRole('textbox', { name: 'editor.value' }), { target: { value: 'Welcome' } });
  fireEvent.click(screen.getByRole('button', { name: 'actions.save' }));
  expect(state.upsert).toHaveBeenCalledWith({
    path: { resourceId: 7, flowId: 3, scope: Scope.RESOURCE, key: 'greeting' },
    body: { value: 'Welcome' },
  });
  const error = new Error('Denied');
  act(() => state.upsertOptions.onError(error));
  expect(state.error).toHaveBeenCalledWith(expect.objectContaining({ error }));
  fireEvent.click(screen.getByRole('button', { name: 'actions.cancel' }));
  expect(screen.getByText('greeting')).toBeTruthy();
});
it('keeps the placeholder row without actions while there are no variables', async () => {
  await open();
  expect(screen.getByText('table.empty')).toBeTruthy();
  expect(screen.queryByRole('button', { name: /^Actions for/ })).toBeNull();
});
it('requires confirmation before deletion and handles its success and error callbacks', async () => {
  state.rows = [{ scope: Scope.RESOURCE, key: 'old', valueType: 'number', value: 42, updatedAt: 'Today' }];
  state.remove.mockResolvedValue(undefined);
  await open();
  await choose('tabs.resource');
  await chooseAction('old', 'actions.delete');
  let dialog = await screen.findByRole('alertdialog');
  expect(within(dialog).getByText('actions.confirmDeleteMessage')).toBeTruthy();
  await userEvent.click(within(dialog).getByRole('button', { name: 'Cancel' }));
  await waitFor(() => expect(screen.queryByRole('alertdialog')).toBeNull());
  expect(state.remove).not.toHaveBeenCalled();
  await chooseAction('old', 'actions.delete');
  dialog = await screen.findByRole('alertdialog');
  await userEvent.click(within(dialog).getByRole('button', { name: 'actions.delete' }));
  expect(state.remove).toHaveBeenCalledWith({ path: { resourceId: 7, flowId: 3, scope: Scope.RESOURCE, key: 'old' } });
  await waitFor(() => expect(screen.queryByRole('alertdialog')).toBeNull());
  const error = new Error('Denied');
  act(() => state.removeOptions.onError(error));
  expect(state.error).toHaveBeenCalledWith(expect.objectContaining({ error }));
  act(() => state.removeOptions.onSuccess());
  expect(state.invalidate).toHaveBeenCalledWith({ queryKey: ['resource-variables', 7, 3] });
  expect(state.success).toHaveBeenCalledWith({ title: 'toast.deleted.title' });
});
it('offers the flow, resource and global scopes in a resource flow and saves a flow variable under the flow', async () => {
  state.rows = [
    { scope: Scope.FLOW, key: 'step', valueType: 'number', value: 2, updatedAt: 'Today' },
    { scope: Scope.RESOURCE, key: 'step', valueType: 'number', value: 9, updatedAt: 'Today' },
  ];
  await open();
  await userEvent.click(screen.getByRole('button', { name: /table\.scope$/ }));
  expect((await screen.findAllByRole('option')).map((option) => option.textContent)).toEqual([
    'filter.all',
    'tabs.flow',
    'tabs.resource',
    'tabs.global',
  ]);
  await userEvent.click(screen.getByRole('option', { name: 'tabs.flow' }));
  // Narrowed to the flow, only its own variable shows.
  expect(screen.getByText('2')).toBeTruthy();
  expect(screen.queryByText('9')).toBeNull();
  fireEvent.click(screen.getByRole('button', { name: 'actions.add' }));
  fireEvent.change(screen.getByRole('textbox', { name: 'editor.key' }), { target: { value: 'mode' } });
  fireEvent.change(screen.getByRole('textbox', { name: 'editor.value' }), { target: { value: 'on' } });
  fireEvent.click(screen.getByRole('button', { name: 'actions.save' }));
  expect(state.upsert).toHaveBeenCalledWith({
    path: { resourceId: 7, flowId: 3, scope: Scope.FLOW, key: 'mode' },
    body: { value: 'on' },
  });
});
it('hides the resource scope in a global flow and uses the routes of the global flow', async () => {
  state.rows = [{ scope: Scope.FLOW, key: 'step', valueType: 'number', value: 2, updatedAt: 'Today' }];
  await open({ kind: 'global', flowId: 5 });
  await userEvent.click(screen.getByRole('button', { name: /table\.scope$/ }));
  expect((await screen.findAllByRole('option')).map((option) => option.textContent)).toEqual([
    'filter.all',
    'tabs.flow',
    'tabs.global',
  ]);
  await userEvent.keyboard('{Escape}');
  fireEvent.click(screen.getByRole('button', { name: 'actions.add' }));
  fireEvent.change(screen.getByRole('textbox', { name: 'editor.key' }), { target: { value: 'mode' } });
  fireEvent.change(screen.getByRole('textbox', { name: 'editor.value' }), { target: { value: 'on' } });
  fireEvent.click(screen.getByRole('button', { name: 'actions.save' }));
  expect(state.globalUpsert).toHaveBeenCalledWith({
    path: { flowId: 5, scope: Scope.FLOW, key: 'mode' },
    body: { value: 'on' },
  });
  expect(state.upsert).not.toHaveBeenCalled();
  act(() => state.globalUpsertOptions.onSuccess());
  expect(state.invalidate).toHaveBeenCalledWith({ queryKey: ['global-variables', 5] });
});
it('refuses a new variable whose key exists in that scope instead of replacing it', async () => {
  state.rows = [{ scope: Scope.FLOW, key: 'step', valueType: 'number', value: 2, updatedAt: 'Today' }];
  await open();
  fireEvent.click(screen.getByRole('button', { name: 'actions.add' }));
  fireEvent.change(screen.getByRole('textbox', { name: 'editor.key' }), { target: { value: 'step' } });
  fireEvent.change(screen.getByRole('textbox', { name: 'editor.value' }), { target: { value: 'x' } });
  fireEvent.click(screen.getByRole('button', { name: 'actions.save' }));
  expect(screen.getByText('editor.errors.keyTaken')).toBeTruthy();
  expect(state.upsert).not.toHaveBeenCalled();
});
it('shows a loading state instead of "No variables yet." while the variables load', async () => {
  state.loading = true;
  await open();
  expect(screen.queryByText('table.empty')).toBeNull();
});
it('keeps the load error while a retry runs, but not for another flow', async () => {
  state.list = failedQuery();
  const modal = (flowId: number) => (
    <VariablesModal owner={{ kind: 'resource', resourceId: 7, flowId }}>
      {(open) => <button onClick={open}>Variables</button>}
    </VariablesModal>
  );
  const view = render(modal(3));
  fireEvent.click(screen.getByText('Variables'));
  await screen.findByText('table.loadError');

  state.list = retryingQuery();
  view.rerender(modal(3));
  expect(screen.getByText('table.loadError')).toBeTruthy();

  view.rerender(modal(4));
  expect(screen.queryByText('table.loadError')).toBeNull();
});
it('does not call the list empty after a failed refresh, and shows its retry as running', async () => {
  state.list = failedQuery({ data: [], isFetching: true });
  await open();
  expect(screen.getByText('table.loadError')).toBeTruthy();
  expect(screen.queryByText('table.empty')).toBeNull();
  expect(screen.getByRole('button', { name: /Retry/ }).getAttribute('data-pending')).toBe('true');
});
