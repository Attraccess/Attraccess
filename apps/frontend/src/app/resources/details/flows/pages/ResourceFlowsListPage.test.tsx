import '@testing-library/jest-dom/vitest';
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent, { UserEvent } from '@testing-library/user-event';
import { Route } from 'react-router-dom';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { ResourceFlowsListPage } from './ResourceFlowsListPage';
import { TestWrapper } from '../../../../../test-utils/wrappers';

const state = vi.hoisted(() => ({
  flows: [] as Array<{ id: number; name: string; description: string | null; enabled: boolean; nodeCount: number }>,
  update: vi.fn(),
  remove: vi.fn(),
  create: vi.fn(),
  navigate: vi.fn(),
}));

vi.mock('react-router-dom', async (importOriginal) => ({
  ...(await importOriginal<typeof import('react-router-dom')>()),
  useNavigate: () => state.navigate,
}));

vi.mock('@attraccess/react-query-client', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@attraccess/react-query-client')>()),
  useListResourceFlows: () => ({ data: state.flows, isLoading: false, isError: false }),
  useUpdateResourceFlow: () => ({ mutate: state.update, isPending: false }),
  useDeleteResourceFlow: () => ({ mutateAsync: state.remove, isPending: false }),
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
    { id: 1, name: 'Main flow', description: null, enabled: true, nodeCount: 3 },
    { id: 2, name: 'Notify', description: 'Tells the team', enabled: false, nodeCount: 0 },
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

    await user.click(within(screen.getByRole('row', { name: /Main flow/ })).getByText('3'));
    expect(state.navigate).toHaveBeenLastCalledWith('/resources/5/flows/1');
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

  it('offers to create a flow when the resource has none', async () => {
    state.flows = [];
    const user = userEvent.setup();
    renderPage();

    expect(screen.getByText('This resource has no flows yet.')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Create flow' }));
    expect(await screen.findByRole('dialog')).toBeInTheDocument();
  });
});
