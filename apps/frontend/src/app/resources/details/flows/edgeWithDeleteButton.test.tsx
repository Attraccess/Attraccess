import '@testing-library/jest-dom/vitest';
import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import type { EdgeProps } from '@xyflow/react';
import type { ReactNode } from 'react';
import { EdgeWithDeleteButton } from './edgeWithDeleteButton';

const flow = vi.hoisted(() => ({ readOnly: false }));
vi.mock('./context/flowContext', () => ({ useFlowContext: () => flow }));
vi.mock('@xyflow/react', () => ({
  BaseEdge: () => null,
  EdgeLabelRenderer: ({ children }: { children: ReactNode }) => <div>{children}</div>,
  getBezierPath: () => ['', 10, 20],
  useReactFlow: () => ({ setEdges: vi.fn() }),
}));
afterEach(cleanup);

const edge = (selected: boolean) =>
  render(<svg>{<EdgeWithDeleteButton {...({ id: 'e', selected } as unknown as EdgeProps)} />}</svg>);

it('draws the delete button of a selected edge above the node cards', () => {
  flow.readOnly = false;
  edge(true);
  const button = screen.getByRole('button');
  expect(button).toHaveStyle({ position: 'absolute', zIndex: '2000', pointerEvents: 'all' });
  expect(button).toHaveClass('nopan', 'nodrag');
});

it.each([
  [false, false],
  [true, true],
])('has no button when selected is %s and view-only is %s', (selected, readOnly) => {
  flow.readOnly = readOnly;
  edge(selected);
  expect(screen.queryByRole('button')).not.toBeInTheDocument();
});
