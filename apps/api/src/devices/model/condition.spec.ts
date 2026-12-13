import type { DeviceValue } from '@attraccess/plugins-backend-sdk';
import { judge, meets, type Memory, type StartRule } from './condition';

const LIVE = { live: true, startOnCurrent: false };
const ASKED = { live: false, startOnCurrent: false };
const ASKED_OPT_IN = { live: false, startOnCurrent: true };

/** Feeds values in order and returns the ones that started the flow. */
function starts(rule: StartRule, values: (DeviceValue | null)[], how = LIVE) {
  let memory: Memory | null = null;
  const started: (DeviceValue | null)[] = [];
  for (const value of values) {
    const result = judge(rule, memory, value, how);
    memory = result.memory;
    if (result.start) started.push(value);
  }
  return started;
}

describe('when a value starts a flow', () => {
  const above: StartRule = { kind: 'above', limit: 100, hysteresis: 0 };
  const below: StartRule = { kind: 'below', limit: 100, hysteresis: 0 };

  it('starts once per crossing, not for further readings on the same side', () => {
    expect(starts(above, [10, 150, 160, 170, 20, 30, 120])).toEqual([150, 120]);
    expect(starts(below, [150, 90, 80, 10, 150, 99])).toEqual([90, 99]);
  });

  it('counts a value equal to the limit as neither above nor below', () => {
    expect(starts(above, [50, 100, 100])).toEqual([]);
    expect(starts(below, [150, 100, 100])).toEqual([]);
    // It is back at the limit, so the next value above it is a new crossing.
    expect(starts(above, [50, 101, 100, 101])).toEqual([101, 101]);
  });

  it('starts nothing on the first value, on either side', () => {
    expect(starts(above, [150, 160])).toEqual([]);
    expect(starts(below, [10, 5])).toEqual([]);
  });

  it('needs the value to go back by the hysteresis before it starts again', () => {
    expect(starts({ ...above, hysteresis: 10 }, [50, 101, 95, 101, 91, 102, 90, 103])).toEqual([101, 103]);
    expect(starts({ ...below, hysteresis: 10 }, [150, 99, 105, 99, 110, 98])).toEqual([99, 98]);
    // A first value between the two is not above: the first crossing counts.
    expect(starts({ ...above, hysteresis: 10 }, [95, 101])).toEqual([101]);
  });

  it('is not thrown off by binary fractions', () => {
    expect(starts({ kind: 'above', limit: 0.3, hysteresis: 0.1 }, [0, 0.4, 0.2, 0.4])).toEqual([0.4, 0.4]);
    expect(starts({ kind: 'any', minimumChange: 0.1 }, [0.2, 0.3])).toEqual([0.3]);
  });

  it('starts when a boolean or enum becomes the value', () => {
    expect(starts({ kind: 'becomes', equals: true }, [false, true, true, false, true])).toEqual([true, true]);
    expect(starts({ kind: 'becomes', equals: 'lockJammed' }, [null, 'lockJammed', null, 'lockJammed'])).toEqual([
      'lockJammed',
      'lockJammed',
    ]);
  });

  it('measures a minimum change from the value that last started the flow', () => {
    expect(starts({ kind: 'any', minimumChange: 5 }, [100, 103, 105, 106, 100])).toEqual([105, 100]);
    expect(starts({ kind: 'any', minimumChange: 0 }, [1, 1, 2, 2])).toEqual([2]);
  });

  it('takes a counter that drops as reset: nothing starts, and changes are measured from there', () => {
    const counter: StartRule = { kind: 'any', minimumChange: 1, cumulative: true };
    expect(starts(counter, [10, 10.5, 11, 0.2, 0.9, 1.2])).toEqual([11, 1.2]);
    // A drop that stays above the last reference is a reset as well.
    expect(starts(counter, [5, 10, 14, 12, 12.5, 13])).toEqual([10, 14, 13]);
    expect(starts({ ...counter, cumulative: false }, [10, 0.2])).toEqual([0.2]);
  });

  it('starts nothing during the minimum interval and judges the next value after it again', () => {
    const PAUSED = { ...LIVE, paused: true };
    const low = judge(above, null, 10, LIVE);
    const held = judge(above, low.memory, 150, PAUSED);
    expect(held).toMatchObject({ start: null, held: true });
    expect(judge(above, held.memory, 160, LIVE).start).toEqual({ previousValue: 10, observation: 'live' });
    const any: StartRule = { kind: 'any', minimumChange: 5 };
    const moved = judge(any, judge(any, null, 100, LIVE).memory, 110, PAUSED);
    expect(moved.start).toBeNull();
    expect(judge(any, moved.memory, 111, LIVE).start).toEqual({ previousValue: 100, observation: 'live' });
  });

  it('only moves the baseline for a value nobody saw change', () => {
    expect(starts(above, [10, 150, 10], ASKED)).toEqual([]);
    const high = judge(above, judge(above, null, 10, LIVE).memory, 150, ASKED);
    expect(high.start).toBeNull();
    expect(judge(above, high.memory, 160, LIVE).start).toBeNull();
  });

  it('starts once on a current value with the opt-in, unless that was known already', () => {
    const first = judge(above, null, 150, ASKED_OPT_IN);
    expect(first.start).toEqual({ previousValue: null, observation: 'current' });
    expect(judge(above, first.memory, 150, ASKED_OPT_IN).start).toBeNull();
    const low = judge(above, first.memory, 10, LIVE);
    expect(judge(above, low.memory, 150, ASKED_OPT_IN).start).toEqual({ previousValue: 10, observation: 'current' });
  });

  it('needs a known earlier value for any change', () => {
    const rule: StartRule = { kind: 'any', minimumChange: 0 };
    const first = judge(rule, null, 5, ASKED_OPT_IN);
    expect(first.start).toBeNull();
    expect(judge(rule, first.memory, 6, ASKED_OPT_IN).start).toEqual({ previousValue: 5, observation: 'current' });
  });
});

describe('what a wait waits for', () => {
  it.each([
    [{ kind: 'above', limit: 5 } as const, 5, false],
    [{ kind: 'above', limit: 5 } as const, 5.1, true],
    [{ kind: 'below', limit: 5 } as const, 5, false],
    [{ kind: 'below', limit: 5 } as const, 4, true],
    [{ kind: 'equals', equals: 0.3 } as const, 0.1 + 0.2, true],
    [{ kind: 'equals', equals: true } as const, true, true],
    [{ kind: 'equals', equals: 'locked' } as const, 'unlocked', false],
    [{ kind: 'above', limit: 5 } as const, true, false],
  ])('%j with %s: %s', (condition, value, met) => expect(meets(condition, value)).toBe(met));
});
