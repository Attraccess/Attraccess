import { ReaderImageCache } from './reader-image-cache';

const picture = (bytes: number) => ({ jpeg: Buffer.alloc(bytes) });
type Picture = ReturnType<typeof picture>;

describe('ReaderImageCache', () => {
  let cache: ReaderImageCache<Picture>;
  beforeEach(() => {
    jest.useFakeTimers({ now: 1_000_000, doNotFake: ['nextTick', 'setImmediate', 'queueMicrotask'] });
    cache = new ReaderImageCache<Picture>({ maxBytes: 100, ttlMs: 10_000, failureTtlMs: 1_000 });
  });
  afterEach(() => jest.useRealTimers());

  it('makes a picture once for everyone asking, and again after it expired', async () => {
    const make = jest.fn(async () => picture(10));
    const [first, second] = await Promise.all([cache.load('a', make), cache.load('a', make)]);
    expect(first).toBe(second);
    expect(cache.peek('a')).toBe(first);
    jest.setSystemTime(1_000_000 + 10_001);
    expect(cache.peek('a')).toBeUndefined();
    await cache.load('a', make);
    expect(make).toHaveBeenCalledTimes(2);
  });

  it('tries a failed picture again after the failure time', async () => {
    const make = jest.fn(async () => null);
    await expect(cache.load('a', make)).resolves.toBeNull();
    await cache.load('a', make);
    expect(cache.peek('a')).toBeNull();
    expect(make).toHaveBeenCalledTimes(1);
    jest.setSystemTime(1_000_000 + 1_001);
    await cache.load('a', make);
    expect(make).toHaveBeenCalledTimes(2);
  });

  it('makes a picture again sooner when its maker asks so', async () => {
    const make = jest.fn(async (entry: { expireIn(ms: number): void }) => {
      entry.expireIn(500);
      return picture(10);
    });
    await cache.load('a', make);
    jest.setSystemTime(1_000_000 + 400);
    await cache.load('a', make);
    expect(make).toHaveBeenCalledTimes(1);
    jest.setSystemTime(1_000_000 + 501);
    await cache.load('a', make);
    expect(make).toHaveBeenCalledTimes(2);
  });

  it('drops the least recently used pictures past its size', async () => {
    await cache.load('a', async () => picture(40));
    await cache.load('b', async () => picture(40));
    await cache.load('a', async () => picture(40)); // a is used again: b is now the oldest
    await cache.load('c', async () => picture(40));
    expect(cache.peek('a')).toBeTruthy();
    expect(cache.peek('b')).toBeUndefined();
    expect(cache.peek('c')).toBeTruthy();
  });

  it('never drops a picture still being made', async () => {
    let finish!: (value: Picture) => void;
    const slow = jest.fn(() => new Promise<Picture>((resolve) => (finish = resolve)));
    const pending = cache.load('slow', slow);
    // Past its size while "slow" is being made: what is made goes, "slow" stays and is made only once.
    await cache.load('big', async () => picture(150));
    expect(cache.peek('big')).toBeUndefined();
    expect(cache.load('slow', slow)).toBe(pending);
    expect(slow).toHaveBeenCalledTimes(1);
    finish(picture(10));
    await expect(pending).resolves.toEqual(picture(10));
  });

  it('removes expired failures when another picture is made', async () => {
    await cache.load('gone', async () => null);
    jest.setSystemTime(1_000_000 + 1_001);
    await cache.load('other', async () => picture(10));
    expect(cache['entries'].has('gone')).toBe(false);
  });
});
