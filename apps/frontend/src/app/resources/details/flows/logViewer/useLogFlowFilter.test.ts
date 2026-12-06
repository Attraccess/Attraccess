import { act, renderHook } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { flowIdsOfFilter, parseStoredFilter, useLogFlowFilter } from './useLogFlowFilter';

const resource = { kind: 'resource', resourceId: 7, flowId: 3 } as const;

describe('parseStoredFilter', () => {
  it.each([null, '', 'not json', '{"mode":"nope"}', '{"mode":"choose"}', '{"mode":"choose","flowIds":["a"]}'])(
    'falls back to the open flow for %p',
    (raw) => expect(parseStoredFilter(raw)).toEqual({ mode: 'this' }),
  );

  it('reads the two other choices', () => {
    expect(parseStoredFilter('{"mode":"all"}')).toEqual({ mode: 'all' });
    expect(parseStoredFilter('{"mode":"choose","flowIds":[1,2]}')).toEqual({ mode: 'choose', flowIds: [1, 2] });
  });
});

describe('flowIdsOfFilter', () => {
  it('names the flows that pass, and none for "all flows"', () => {
    expect(flowIdsOfFilter({ mode: 'this' }, 3)).toEqual([3]);
    expect(flowIdsOfFilter({ mode: 'choose', flowIds: [1, 4] }, 3)).toEqual([1, 4]);
    expect(flowIdsOfFilter({ mode: 'all' }, 3)).toBeUndefined();
  });
});

describe('useLogFlowFilter', () => {
  beforeEach(() => localStorage.clear());
  afterEach(() => vi.restoreAllMocks());

  it('starts on the open flow and remembers a choice per browser and owner, not per flow', () => {
    const first = renderHook(() => useLogFlowFilter(resource));
    expect(first.result.current.filter).toEqual({ mode: 'this' });

    act(() => first.result.current.setFilter({ mode: 'all' }));
    first.unmount();

    // Another flow of the same resource, and a later visit, see the choice; other owners do not.
    const second = renderHook(() => useLogFlowFilter({ ...resource, flowId: 9 }));
    expect(second.result.current.filter).toEqual({ mode: 'all' });
    const other = renderHook(() => useLogFlowFilter({ kind: 'resource', resourceId: 8, flowId: 1 }));
    expect(other.result.current.filter).toEqual({ mode: 'this' });
  });

  it('works without usable storage', () => {
    vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => {
      throw new Error('blocked');
    });
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new Error('blocked');
    });
    const { result } = renderHook(() => useLogFlowFilter({ kind: 'global', flowId: 1 }));
    expect(result.current.filter).toEqual({ mode: 'this' });

    act(() => result.current.setFilter({ mode: 'choose', flowIds: [1] }));

    expect(result.current.filter).toEqual({ mode: 'choose', flowIds: [1] });
  });
});
