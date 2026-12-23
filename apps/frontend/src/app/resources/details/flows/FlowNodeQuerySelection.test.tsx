import '@testing-library/jest-dom/vitest';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter, useNavigate } from 'react-router-dom';
import { useState } from 'react';
import { type Node } from '@xyflow/react';
import { FlowNodeQuerySelection } from './FlowNodeQuerySelection';

const mocks = vi.hoisted(() => ({ initialized: false, fitView: vi.fn(), tellMissing: vi.fn() }));
vi.mock('./useMissingNodeNotice', () => ({ useMissingNodeNotice: () => mocks.tellMissing }));
vi.mock('@xyflow/react', () => ({
  useNodesInitialized: () => mocks.initialized,
  useReactFlow: () => ({ fitView: mocks.fitView }),
}));
const id = 'node /?#&+%';
const initial: Node[] = [id, 'other'].map((id) => ({ id, position: { x: 1, y: 2 }, data: { unsaved: true } }));

function Host() {
  const [nodes, setNodes] = useState(initial);
  const navigate = useNavigate();
  return (
    <>
      <FlowNodeQuerySelection nodes={nodes} setNodes={setNodes} fitViewOptions={{ padding: 0.3 }} />
      <output>{JSON.stringify(nodes)}</output>
      {nodes.map((node) => (
        <div key={node.id} className="react-flow__node" data-id={node.id} data-testid={`node-${node.id}`} />
      ))}
      <button onClick={() => setNodes((current) => current.map((node) => ({ ...node, selected: false })))}>
        Deselect
      </button>
      <button onClick={() => navigate('?node=other')}>Other</button>
      <button onClick={() => navigate('?node=missing')}>Missing</button>
    </>
  );
}

beforeEach(() => {
  mocks.initialized = false;
  mocks.fitView.mockClear();
  mocks.tellMissing.mockClear();
});
afterEach(() => vi.useRealTimers());

it('waits for measured nodes, selects the decoded ID and preserves unsaved edits', async () => {
  mocks.initialized = true;
  render(
    <MemoryRouter initialEntries={[`/resources/42/flows?node=${encodeURIComponent(id)}`]}>
      <Host />
    </MemoryRouter>,
  );
  await waitFor(() =>
    expect(mocks.fitView).toHaveBeenCalledWith({ padding: 0.3, nodes: [{ id }], duration: 300, maxZoom: 1 }),
  );
  expect(JSON.parse(screen.getByRole('status').textContent ?? '')).toEqual(
    initial.map((node) => ({ ...node, selected: node.id === id })),
  );
  fireEvent.click(screen.getByText('Deselect'));
  expect(mocks.fitView).toHaveBeenCalledTimes(1);
  fireEvent.click(screen.getByText('Other'));
  expect(mocks.fitView).toHaveBeenLastCalledWith({
    padding: 0.3,
    nodes: [{ id: 'other' }],
    duration: 300,
    maxZoom: 1,
  });
  expect(screen.getByTestId('node-other')).toHaveAttribute('data-located', 'true');
  expect(screen.getByTestId(`node-${id}`)).not.toHaveAttribute('data-located');
});

it.each(['', '?node='])('ignores a missing query target: %s', (search) => {
  mocks.initialized = true;
  render(
    <MemoryRouter initialEntries={[`/resources/42/flows${search}`]}>
      <Host />
    </MemoryRouter>,
  );
  expect(mocks.fitView).not.toHaveBeenCalled();
  expect(JSON.parse(screen.getByRole('status').textContent ?? '')).toEqual(initial);
});

it('rings the node for about 3 seconds, as an attribute of its element and not of the flow', async () => {
  vi.useFakeTimers({ shouldAdvanceTime: true });
  mocks.initialized = true;
  render(
    <MemoryRouter initialEntries={['/resources/42/flows?node=other']}>
      <Host />
    </MemoryRouter>,
  );
  await waitFor(() => expect(screen.getByTestId('node-other')).toHaveAttribute('data-located', 'true'));
  expect(screen.getByTestId(`node-${id}`)).not.toHaveAttribute('data-located');
  expect(JSON.parse(screen.getByRole('status').textContent ?? '')).toEqual(
    initial.map((node) => ({ ...node, selected: node.id === 'other' })),
  );
  act(() => void vi.advanceTimersByTime(2500));
  expect(screen.getByTestId('node-other')).toHaveAttribute('data-located', 'true');
  act(() => void vi.advanceTimersByTime(600));
  expect(screen.getByTestId('node-other')).not.toHaveAttribute('data-located');
});

it('tells once that the node is not in the flow, and selects nothing', () => {
  mocks.initialized = true;
  render(
    <MemoryRouter initialEntries={['/resources/42/flows?node=missing']}>
      <Host />
    </MemoryRouter>,
  );
  // A change of the nodes runs the selection again: it must not tell twice.
  fireEvent.click(screen.getByText('Deselect'));
  expect(mocks.tellMissing).toHaveBeenCalledTimes(1);
  expect(mocks.tellMissing).toHaveBeenCalledWith('missing');
  expect(mocks.fitView).not.toHaveBeenCalled();
  expect(JSON.parse(screen.getByRole('status').textContent ?? '')).toEqual(
    initial.map((node) => ({ ...node, selected: false })),
  );
});

it('takes the ring of the last link away when the next one leads nowhere', async () => {
  mocks.initialized = true;
  render(
    <MemoryRouter initialEntries={['/resources/42/flows?node=other']}>
      <Host />
    </MemoryRouter>,
  );
  await waitFor(() => expect(screen.getByTestId('node-other')).toHaveAttribute('data-located', 'true'));
  fireEvent.click(screen.getByText('Missing'));
  expect(mocks.tellMissing).toHaveBeenCalledWith('missing');
  expect(screen.getByTestId('node-other')).not.toHaveAttribute('data-located');
});

it('waits for the measured nodes before it tells anything', () => {
  mocks.initialized = false;
  render(
    <MemoryRouter initialEntries={['/resources/42/flows?node=missing']}>
      <Host />
    </MemoryRouter>,
  );
  expect(mocks.tellMissing).not.toHaveBeenCalled();
});
