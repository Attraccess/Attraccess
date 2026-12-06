import { beforeEach, describe, expect, it, vi } from 'vitest';
import { renderHook } from '@testing-library/react';
import { useFlowLinkReceiversQuery, type FlowOwner } from './flowOwner';

const queries = vi.hoisted(() => ({ resource: vi.fn(), global: vi.fn() }));

vi.mock('@attraccess/react-query-client', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@attraccess/react-query-client')>()),
  useListResourceFlowLinkReceivers: queries.resource,
  useListGlobalFlowLinkReceivers: queries.global,
}));

const resource: FlowOwner = { kind: 'resource', resourceId: 4, flowId: 3 };
const global: FlowOwner = { kind: 'global', flowId: 9 };

describe('useFlowLinkReceiversQuery', () => {
  beforeEach(() => {
    queries.resource.mockReset().mockReturnValue({ data: ['of the resource'] });
    queries.global.mockReset().mockReturnValue({ data: ['of the global flow'] });
  });

  it('asks the resource endpoint for a resource flow and returns its answer', () => {
    const { result } = renderHook(() => useFlowLinkReceiversQuery(resource));

    expect(result.current.data).toEqual(['of the resource']);
    expect(queries.resource).toHaveBeenCalledWith({ path: { resourceId: 4, flowId: 3 } }, undefined, { enabled: true });
    expect(queries.global.mock.calls[0][2]).toEqual({ enabled: false });
  });

  it('asks the global endpoint for a global flow and returns its answer', () => {
    const { result } = renderHook(() => useFlowLinkReceiversQuery(global));

    expect(result.current.data).toEqual(['of the global flow']);
    expect(queries.global).toHaveBeenCalledWith({ path: { flowId: 9 } }, undefined, { enabled: true });
    expect(queries.resource.mock.calls[0][2]).toEqual({ enabled: false });
  });

  it('asks for nothing while it is switched off or the flow is not known yet', () => {
    renderHook(() => useFlowLinkReceiversQuery(resource, false));
    expect(queries.resource.mock.calls[0][2]).toEqual({ enabled: false });

    queries.resource.mockClear();
    renderHook(() => useFlowLinkReceiversQuery({ kind: 'resource', resourceId: 4, flowId: 0 }));
    expect(queries.resource.mock.calls[0][2]).toEqual({ enabled: false });
  });
});
