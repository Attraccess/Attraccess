import { renderHook, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { useControlSchema } from './useControlSchema';

const state = vi.hoisted(() => ({ resolve: vi.fn() }));
vi.mock('../flowOwner', () => ({ useResolveFlowNodeSchema: () => state.resolve }));

const OWNER = { kind: 'resource', resourceId: 5, flowId: 3 } as const;
const answer = (properties: Record<string, unknown>) => ({ configSchema: { properties, required: ['action'] } });

beforeEach(() => {
  state.resolve.mockReset();
});

describe('useControlSchema', () => {
  it('asks the node schema for the chosen device and gives its settings', async () => {
    state.resolve.mockResolvedValue(answer({ action: { type: 'string' } }));
    const { result } = renderHook(() => useControlSchema(OWNER, { provider: 'custom', deviceId: 'plug' }));
    expect(result.current.isLoading).toBe(true);
    await waitFor(() => expect(result.current.isLoading).toBe(false));
    expect(result.current.schema).toEqual({ properties: { action: { type: 'string' } }, required: ['action'] });
    expect(state.resolve).toHaveBeenCalledWith('output.device.control', { provider: 'custom', deviceId: 'plug' });
  });

  it('says when the schema cannot be loaded', async () => {
    state.resolve.mockRejectedValue(new Error('offline'));
    const { result } = renderHook(() => useControlSchema(OWNER, { provider: 'custom', deviceId: 'plug' }));
    await waitFor(() => expect(result.current.hasFailed).toBe(true));
    expect(result.current.schema).toBeNull();
  });

  it('never gives the schema of the previous device while another one loads', async () => {
    state.resolve.mockResolvedValueOnce(answer({ action: { type: 'string', title: 'old' } }));
    const { result, rerender } = renderHook(({ config }) => useControlSchema(OWNER, config), {
      initialProps: { config: { provider: 'custom', deviceId: 'a' } as Record<string, unknown> },
    });
    await waitFor(() => expect(result.current.schema).not.toBeNull());
    state.resolve.mockReturnValueOnce(new Promise(() => undefined));
    rerender({ config: { provider: 'custom', deviceId: 'b' } });
    expect(result.current.schema).toBeNull();
    expect(result.current.isLoading).toBe(true);
  });

  it('keeps the schema of the same device while a narrower choice loads', async () => {
    state.resolve.mockResolvedValueOnce(answer({ action: { type: 'string' } }));
    const { result, rerender } = renderHook(({ config }) => useControlSchema(OWNER, config), {
      initialProps: { config: { provider: 'custom', deviceId: 'a' } as Record<string, unknown> },
    });
    await waitFor(() => expect(result.current.schema).not.toBeNull());
    state.resolve.mockReturnValueOnce(new Promise(() => undefined));
    rerender({ config: { provider: 'custom', deviceId: 'a', action: 'on' } });
    expect(result.current.schema).not.toBeNull();
    expect(result.current.isLoading).toBe(true);
  });

  it('asks nothing when it is not enabled', () => {
    const { result } = renderHook(() => useControlSchema(OWNER, { provider: 'custom' }, false));
    expect(result.current).toEqual({ schema: null, isLoading: false, hasFailed: false });
    expect(state.resolve).not.toHaveBeenCalled();
  });
});
