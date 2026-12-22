import { ExecutionContext, HttpException } from '@nestjs/common';
import { KeyedFixedWindowLimiter } from './keyed-fixed-window-limiter';

describe('KeyedFixedWindowLimiter', () => {
  let now = 1_000_000;
  beforeEach(() => jest.spyOn(Date, 'now').mockImplementation(() => now));
  afterEach(() => jest.restoreAllMocks());

  const setHeader = jest.fn();
  const context = { switchToHttp: () => ({ getResponse: () => ({ setHeader }) }) } as unknown as ExecutionContext;
  const allowed = (
    limiter: KeyedFixedWindowLimiter<'short' | 'long'>,
    name: 'short' | 'long',
    key: string,
    cost = 1,
  ) => {
    try {
      limiter.hit(context, name, key, cost);
      return true;
    } catch (error) {
      if (error instanceof HttpException && error.getStatus() === 429) return false;
      throw error;
    }
  };

  it('counts per limit and key, answers 429 with Retry-After over the limit, and opens a new window later', () => {
    const limiter = new KeyedFixedWindowLimiter({
      short: { limit: 2, windowMs: 60_000 },
      long: { limit: 1, windowMs: 600_000 },
    });

    expect(allowed(limiter, 'short', 'a', 2)).toBe(true);
    expect(allowed(limiter, 'short', 'a')).toBe(false);
    expect(setHeader).toHaveBeenLastCalledWith('Retry-After', '60');
    expect(allowed(limiter, 'short', 'b')).toBe(true);
    expect(allowed(limiter, 'long', 'a')).toBe(true);

    now += 60_000;
    expect(allowed(limiter, 'short', 'a')).toBe(true);
    // A new short window evicts only the short limit's stale entries.
    expect(allowed(limiter, 'long', 'a')).toBe(false);
  });

  describe('take, giveBack and forget', () => {
    const create = () =>
      new KeyedFixedWindowLimiter({
        short: { limit: 2, windowMs: 60_000 },
        long: { limit: 3, windowMs: 600_000 },
      });
    const both = (key = 'a') => [
      { name: 'short' as const, key },
      { name: 'long' as const, key },
    ];
    const takeOrFail = (limiter: ReturnType<typeof create>, units = both()) => {
      const result = limiter.take(units);
      if (result.allowed === false) throw new Error('refused');
      return result.taken;
    };

    it('needs room in every window, and a refused attempt uses up nothing', () => {
      const limiter = create();
      takeOrFail(limiter);
      takeOrFail(limiter);

      for (let i = 0; i < 5; i += 1) expect(limiter.take(both())).toEqual({ allowed: false, retryAfterSeconds: 60 });
      expect(limiter.take(both('b')).allowed).toBe(true);

      // The refusals did not count in the long window, so its third unit is still there ...
      now += 60_000;
      expect(limiter.take(both()).allowed).toBe(true);
      // ... and the longest wait is the one reported.
      expect(limiter.take(both())).toEqual({ allowed: false, retryAfterSeconds: 540 });
      now += 540_000;
      expect(limiter.take(both()).allowed).toBe(true);
    });

    it('lets parallel attempts share the limit, not exceed it', async () => {
      const limiter = create();
      const results = await Promise.all(Array.from({ length: 20 }, async () => limiter.take(both())));
      expect(results.filter((result) => result.allowed)).toHaveLength(2);
    });

    it('gives units back, never below zero', () => {
      const limiter = create();
      const taken = takeOrFail(limiter);
      limiter.giveBack(taken);
      limiter.giveBack(taken);

      takeOrFail(limiter);
      takeOrFail(limiter);
      expect(limiter.take(both()).allowed).toBe(false);
    });

    it('never gives back into a newer window', () => {
      const limiter = create();
      const old = takeOrFail(limiter);
      now += 60_000;
      takeOrFail(limiter);
      takeOrFail(limiter);
      limiter.giveBack(old);
      expect(limiter.take([{ name: 'short', key: 'a' }]).allowed).toBe(false);
    });

    it('forgets all given windows of one key only', () => {
      const limiter = create();
      const old = takeOrFail(limiter);
      takeOrFail(limiter);
      takeOrFail(limiter, both('b'));
      takeOrFail(limiter, both('b'));
      limiter.forget(['short', 'long'], 'a');

      takeOrFail(limiter);
      takeOrFail(limiter);
      limiter.giveBack(old);
      expect(limiter.take(both()).allowed).toBe(false);
      expect(limiter.take(both('b')).allowed).toBe(false);
    });
  });
});
