import { describe, expect, it } from 'vitest';
import { refreshInterval } from './refreshInterval';

const after = (dataUpdateCount: number) => refreshInterval({ state: { dataUpdateCount } });

describe('refreshInterval', () => {
  it('asks again quickly after the page opened, then rarely', () => {
    expect([0, 1, 2, 3, 4, 50].map(after)).toEqual([2_000, 2_000, 2_000, 2_000, 15_000, 15_000]);
  });

  it('does not ask again after a first load that failed, so the error stays visible', () => {
    expect(refreshInterval({ state: { dataUpdateCount: 0, status: 'error' } })).toBe(false);
  });

  it('asks again once a retry after a failed first load succeeded', () => {
    expect(refreshInterval({ state: { dataUpdateCount: 1, status: 'success', data: { devices: [] } } })).toBe(2_000);
  });

  it('keeps asking when a refresh failed but the page still has its data', () => {
    expect(refreshInterval({ state: { dataUpdateCount: 5, status: 'error', data: { devices: [] } } })).toBe(15_000);
  });
});
