import { describe, expect, it } from 'vitest';
import { refreshInterval } from './refreshInterval';

const after = (dataUpdateCount: number) => refreshInterval({ state: { dataUpdateCount } });

describe('refreshInterval', () => {
  it('asks again quickly after the page opened, then rarely', () => {
    expect([0, 1, 2, 3, 4, 50].map(after)).toEqual([2_000, 2_000, 2_000, 2_000, 15_000, 15_000]);
  });
});
