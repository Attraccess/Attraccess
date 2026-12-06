import { renderHook, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import type { ReactNode } from 'react';
import { expect, it, vi } from 'vitest';
import { useNodesOfFlows } from './useNodesOfFlows';

vi.mock('@attraccess/react-query-client', async (importOriginal) => ({
  ...(await importOriginal<object>()),
  getResourceFlowCanvas: async ({ path }: { path: { flowId: number } }) => ({
    data: { nodes: [{ id: `node-of-${path.flowId}`, type: 'timer' }] },
  }),
}));

it('keeps the same map between renders until a canvas changes, so the log list is not rebuilt', async () => {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const wrapper = ({ children }: { children: ReactNode }) => (
    <QueryClientProvider client={client}>{children}</QueryClientProvider>
  );
  const owner = { kind: 'resource', resourceId: 7, flowId: 1 } as const;
  const { result, rerender } = renderHook(({ flowIds }) => useNodesOfFlows(owner, flowIds), {
    wrapper,
    initialProps: { flowIds: [2, 3] },
  });

  await waitFor(() => expect([...result.current.keys()]).toEqual(['node-of-2', 'node-of-3']));
  const first = result.current;
  rerender({ flowIds: [2, 3] });
  expect(result.current).toBe(first);

  rerender({ flowIds: [2] });
  expect([...result.current.keys()]).toEqual(['node-of-2']);
});
