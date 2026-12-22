import '@testing-library/jest-dom/vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import type { EdgeProps } from '@xyflow/react';
import type { ReactNode } from 'react';
import { EdgeWithDeleteButton } from './edgeWithDeleteButton';

const flow = vi.hoisted(() => ({ readOnly: false, setEdges: vi.fn() }));
vi.mock('./context/flowContext', () => ({ useFlowContext: () => flow }));
vi.mock('@xyflow/react', () => ({
  BaseEdge: () => null,
  EdgeLabelRenderer: ({ children }: { children: ReactNode }) => <div>{children}</div>,
  getBezierPath: () => ['', 10, 20],
  useReactFlow: () => ({ setEdges: flow.setEdges }),
}));
afterEach(cleanup);

const edge = (selected: boolean) =>
  render(<EdgeWithDeleteButton {...({ id: 'e', selected } as unknown as EdgeProps)} />);

it('draws the delete button of a selected edge above the node cards', () => {
  flow.readOnly = false;
  edge(true);
  const button = screen.getByRole('button');
  expect(button).toHaveStyle({ position: 'absolute', zIndex: '2000', pointerEvents: 'all' });
  expect(button).toHaveClass('nopan');
});

it('deletes only its own edge', () => {
  flow.readOnly = false;
  edge(true);
  fireEvent.click(screen.getByRole('button'));
  expect(flow.setEdges).toHaveBeenCalledTimes(1);
  const [update] = flow.setEdges.mock.calls[0];
  expect(update([{ id: 'e' }, { id: 'other', selected: true }])).toEqual([{ id: 'other', selected: true }]);
});

it.each([
  [false, false],
  [true, true],
])('has no button when selected is %s and view-only is %s', (selected, readOnly) => {
  flow.readOnly = readOnly;
  edge(selected);
  expect(screen.queryByRole('button')).not.toBeInTheDocument();
});
