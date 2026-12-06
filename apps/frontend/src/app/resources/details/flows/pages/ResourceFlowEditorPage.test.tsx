import '@testing-library/jest-dom/vitest';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { Route } from 'react-router-dom';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { ResourceFlowEditorPage } from './ResourceFlowEditorPage';
import { TestWrapper } from '../../../../../test-utils/wrappers';

const FLOW = { id: 3, name: 'Main flow', description: null, enabled: true };
const state = vi.hoisted(() => ({
  update: vi.fn(),
  owner: undefined as unknown,
  query: undefined as unknown as { data: unknown; isError: boolean },
}));

vi.mock('../FlowEditor', () => ({
  FlowEditor: ({ owner }: { owner: unknown }) => {
    state.owner = owner;
    return <div>editor</div>;
  },
}));
vi.mock('@attraccess/react-query-client', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@attraccess/react-query-client')>()),
  useGetResourceFlow: () => state.query,
  useUpdateResourceFlow: () => ({ mutate: state.update, isPending: false }),
}));

function show() {
  return render(
    <TestWrapper
      initialRoute="/resources/5/flows/3"
      routes={<Route path="/resources/:id/flows/:flowId" element={<ResourceFlowEditorPage />} />}
    />,
  );
}

beforeEach(() => {
  state.query = { data: FLOW, isError: false };
  state.update.mockClear();
});

describe('ResourceFlowEditorPage', () => {
  it('edits that one flow, with its name, switch and details in the header and a way back', async () => {
    const user = userEvent.setup();
    show();

    expect(screen.getByRole('heading', { name: 'Main flow' })).toBeInTheDocument();
    expect(state.owner).toEqual({ kind: 'resource', resourceId: 5, flowId: 3 });
    await user.click(screen.getByRole('switch', { name: 'Enabled' }));
    expect(state.update).toHaveBeenCalledWith({ path: { resourceId: 5, flowId: 3 }, body: { enabled: false } });
    expect(screen.getByRole('button', { name: 'Edit details' })).toBeInTheDocument();
  });

  it('says so and links to the list when the flow cannot be loaded', () => {
    state.query = { data: undefined, isError: true };
    show();

    expect(screen.getByText(/This flow could not be loaded\./)).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Back to the flows' })).toHaveAttribute('href', '/resources/5/flows');
    expect(screen.queryByText('editor')).toBeNull();
  });
});
