import '@testing-library/jest-dom/vitest';
import { act, render, screen, waitFor, within } from '@testing-library/react';
import { QueryClient } from '@tanstack/react-query';
import { UseGetResourceFlowCanvasKeyFn, UseGetResourceFlowKeyFn } from '@attraccess/react-query-client';
import userEvent, { UserEvent } from '@testing-library/user-event';
import { Route } from 'react-router-dom';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { ResourceFlowsListPage } from './ResourceFlowsListPage';
import { TestWrapper } from '../../../../../test-utils/wrappers';

type Path = { resourceId: number; flowId: number };
type DeleteOptions = { onSuccess: (data: unknown, variables: { path: Path }) => void };
type UpdateOptions = { onError: (error: unknown, variables: { path: Path }) => void; onSettled?: unknown };

const state = vi.hoisted(() => ({
  deleteOptions: undefined as unknown as DeleteOptions,
  updateOptions: undefined as unknown as UpdateOptions,
  refresh: vi.fn(),
  flows: [] as Array<{
    id: number;
    name: string;
    description: string | null;
    enabled: boolean;
    nodeCount: number;
    stopped: null | { stoppedAt: string; problemCount: number };
  }>,
  update: vi.fn(),
  remove: vi.fn(),
  create: vi.fn(),
  navigate: vi.fn(),
}));

vi.mock('./useRefreshResourceFlows', () => ({ useRefreshResourceFlows: () => state.refresh }));

vi.mock('react-router-dom', async (importOriginal) => ({
  ...(await importOriginal<typeof import('react-router-dom')>()),
  useNavigate: () => state.navigate,
}));

vi.mock('@attraccess/react-query-client', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@attraccess/react-query-client')>()),
  useListResourceFlows: () => ({ data: state.flows, isLoading: false, isError: false }),
  useUpdateResourceFlow: (_mutationKey: unknown, options: UpdateOptions) => {
    // The details modal uses the same hook; only the list's switch tracks when saving settles.
    if (options.onSettled) state.updateOptions = options;
    return { mutate: state.update, isPending: false };
  },
  useDeleteResourceFlow: (_mutationKey: unknown, options: DeleteOptions) => {
    state.deleteOptions = options;
    return { mutateAsync: state.remove, isPending: false };
  },
  useCreateResourceFlow: (_mutationKey: unknown, options: { onSuccess: (flow: { id: number }) => void }) => ({
    mutate: (variables: unknown) => {
      state.create(variables);
      options.onSuccess({ id: 42 });
    },
    isPending: false,
  }),
}));

async function chooseAction(user: UserEvent, flowName: string, action: string) {
  await user.click(screen.getByRole('button', { name: `Actions for ${flowName}` }));
  await user.click(await screen.findByRole('menuitem', { name: action }));
}

function renderPage() {
  return render(
    <TestWrapper
      initialRoute="/resources/5/flows"
      routes={<Route path="/resources/:id/flows" element={<ResourceFlowsListPage />} />}
    />,
  );
}

beforeEach(() => {
  state.flows = [
    { id: 1, name: 'Main flow', description: null, enabled: true, nodeCount: 3, stopped: null },
    { id: 2, name: 'Notify', description: 'Tells the team', enabled: false, nodeCount: 0, stopped: null },
  ];
  state.update.mockClear();
  state.remove.mockClear();
  state.create.mockClear();
  state.navigate.mockClear();
});

describe('ResourceFlowsListPage', () => {
  it("lists the resource's flows with state and node count", () => {
    renderPage();

    const row = screen.getByRole('row', { name: /Main flow/ });
    expect(within(row).getByText('3')).toBeInTheDocument();
    expect(within(row).getByRole('switch')).toBeChecked();
    expect(within(screen.getByRole('row', { name: /Notify/ })).getByRole('switch')).not.toBeChecked();
  });

  it('warns about a stopped flow and offers its repair', async () => {
    state.flows[1].stopped = { stoppedAt: '2026-12-01T00:00:00.000Z', problemCount: 2 };
    const user = userEvent.setup();
    renderPage();

    expect(screen.getByText('1 flow is stopped')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Notify' })).toHaveAttribute('href', '/resources/5/flows/2');
    expect(within(screen.getByRole('row', { name: /Notify/ })).getByText('Stopped')).toBeInTheDocument();
    expect(within(screen.getByRole('row', { name: /Main flow/ })).queryByText('Stopped')).toBeNull();
    await chooseAction(user, 'Notify', 'Repair');
    expect(state.navigate).toHaveBeenLastCalledWith('/resources/5/flows/2');
  });

  it('switches one flow on or off and locks only its switch while saving', async () => {
    const user = userEvent.setup();
    renderPage();

    await user.click(screen.getByRole('switch', { name: 'Notify enabled' }));

    expect(state.update).toHaveBeenCalledWith({ path: { resourceId: 5, flowId: 2 }, body: { enabled: true } });
    expect(screen.getByRole('switch', { name: 'Notify enabled' })).toBeDisabled();
    expect(screen.getByRole('switch', { name: 'Main flow enabled' })).toBeEnabled();
    expect(state.navigate).not.toHaveBeenCalled();
  });

  it('opens the editor of a flow from its row and from the menu', async () => {
    const user = userEvent.setup();
    renderPage();

    await chooseAction(user, 'Notify', 'Open in editor');
    expect(state.navigate).toHaveBeenLastCalledWith('/resources/5/flows/2');

    // The row is a link: react-aria navigates through HeroUI's RouterProvider, with no router options.
    await user.click(within(screen.getByRole('row', { name: /Main flow/ })).getByText('3'));
    expect(state.navigate).toHaveBeenLastCalledWith('/resources/5/flows/1', undefined);
  });

  it('deletes a flow only after the confirmation', async () => {
    const user = userEvent.setup();
    renderPage();

    await chooseAction(user, 'Main flow', 'Delete');
    expect(state.remove).not.toHaveBeenCalled();
    const dialog = await screen.findByRole('alertdialog');
    await user.click(within(dialog).getByRole('button', { name: 'Delete' }));

    expect(state.remove).toHaveBeenCalledWith({ path: { resourceId: 5, flowId: 1 } });
  });

  it('creates a flow with Enter and opens its editor, and starts empty after a cancel', async () => {
    const user = userEvent.setup();
    renderPage();

    await user.click(screen.getByRole('button', { name: 'Create flow' }));
    let dialog = await screen.findByRole('dialog');
    await user.type(within(dialog).getByRole('textbox', { name: 'Name' }), 'Abandoned');
    await user.click(within(dialog).getByRole('button', { name: 'Cancel' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());

    await user.click(screen.getByRole('button', { name: 'Create flow' }));
    dialog = await screen.findByRole('dialog');
    const name = within(dialog).getByRole('textbox', { name: 'Name' });
    expect(name).toHaveValue('');
    expect(name).toHaveAttribute('maxlength', '200');
    expect(within(dialog).getByRole('textbox', { name: 'Description' })).toHaveAttribute('maxlength', '2000');
    await user.type(name, 'Power{Enter}');

    expect(state.create).toHaveBeenCalledWith({
      path: { resourceId: 5 },
      body: { name: 'Power', description: undefined },
    });
    expect(state.navigate).toHaveBeenCalledWith('/resources/5/flows/42');
  });

  it('drops the cached copy of a deleted flow, so going back cannot show it', () => {
    const removeQueries = vi.spyOn(QueryClient.prototype, 'removeQueries');
    renderPage();

    act(() => state.deleteOptions.onSuccess(undefined, { path: { resourceId: 5, flowId: 1 } }));

    expect(removeQueries.mock.calls.map(([filters]) => filters?.queryKey)).toEqual([
      UseGetResourceFlowKeyFn({ path: { resourceId: 5, flowId: 1 } }),
      UseGetResourceFlowCanvasKeyFn({ path: { resourceId: 5, flowId: 1 } }),
    ]);
    removeQueries.mockRestore();
  });

  it('reads the list again after a failed change, as the flow may be gone', () => {
    renderPage();
    state.refresh.mockClear();

    act(() => state.updateOptions.onError(new Error('gone'), { path: { resourceId: 5, flowId: 1 } }));

    expect(state.refresh).toHaveBeenCalledOnce();
  });

  it('offers to create a flow when the resource has none', async () => {
    state.flows = [];
    const user = userEvent.setup();
    renderPage();

    expect(screen.getByText('This resource has no flows yet.')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Create flow' }));
    expect(await screen.findByRole('dialog')).toBeInTheDocument();
  });
});
