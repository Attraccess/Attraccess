import { KeyedQueue } from './keyed-queue';

/** A promise the test settles. */
function deferred<T = void>() {
  let resolve!: (value: T) => void;
  let reject!: (error: unknown) => void;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

/** Lets every pending promise callback run. */
const settle = () => new Promise((resolve) => setImmediate(resolve));

const tailsOf = (queue: KeyedQueue<string>) => (queue as unknown as { tails: Map<string, unknown> }).tails;

describe('KeyedQueue', () => {
  it('starts the next work of a key only after the one before it settled, in the order queued', async () => {
    const queue = new KeyedQueue<string>();
    const first = deferred<string>();
    const log: string[] = [];

    const one = queue.run('a', async () => {
      log.push('one starts');
      return first.promise;
    });
    const two = queue.run('a', async () => {
      log.push('two starts');
      return 'two';
    });
    await settle();
    expect(log).toEqual(['one starts']);

    first.resolve('one');
    await expect(one).resolves.toBe('one');
    await expect(two).resolves.toBe('two');
    expect(log).toEqual(['one starts', 'two starts']);
  });

  it('runs the work of different keys at the same time', async () => {
    const queue = new KeyedQueue<string>();
    const blocking = deferred();
    const started: string[] = [];

    const a = queue.run('a', async () => {
      started.push('a');
      await blocking.promise;
    });
    const b = queue.run('b', async () => {
      started.push('b');
      return 'b';
    });

    await expect(b).resolves.toBe('b');
    expect(started).toEqual(['a', 'b']);
    blocking.resolve();
    await a;
  });

  it('rejects the caller of failed work and still runs the next work of that key', async () => {
    const queue = new KeyedQueue<string>();
    const failing = queue.run('a', async () => {
      throw new Error('meter gone');
    });
    const next = queue.run('a', async () => 'next');

    await expect(failing).rejects.toThrow('meter gone');
    await expect(next).resolves.toBe('next');
  });

  it('forgets a key once its queue drained, after success and after failure', async () => {
    const queue = new KeyedQueue<string>();
    await queue.run('a', async () => 'done');
    await expect(
      queue.run('b', async () => {
        throw new Error('no');
      }),
    ).rejects.toThrow('no');
    await settle();

    expect(tailsOf(queue).size).toBe(0);
  });

  it('keeps a key while work queued behind the finished work still waits', async () => {
    const queue = new KeyedQueue<string>();
    const first = deferred();
    const second = deferred();
    const log: string[] = [];

    const one = queue.run('a', () => first.promise);
    const two = queue.run('a', async () => {
      log.push('two starts');
      await second.promise;
    });
    first.resolve();
    await one;
    await settle();
    // The first work's cleanup must not drop the key: work queued now still waits for the second.
    expect(tailsOf(queue).has('a')).toBe(true);
    const three = queue.run('a', async () => {
      log.push('three starts');
    });
    await settle();
    expect(log).toEqual(['two starts']);

    second.resolve();
    await two;
    await three;
    expect(log).toEqual(['two starts', 'three starts']);
    await settle();
    expect(tailsOf(queue).size).toBe(0);
  });
});
