import { AtMost } from './at-most';

const settle = () => new Promise((resolve) => setImmediate(resolve));

describe('AtMost', () => {
  it('runs so many of a kind at once, the others in order, also after one failed', async () => {
    const atMost = new AtMost(2);
    const begun: string[] = [];
    const ends: ((error?: Error) => void)[] = [];
    const run = (kind: string, name: string) =>
      atMost.run(kind, () => {
        begun.push(name);
        return new Promise<void>((resolve, reject) => ends.push((error) => (error ? reject(error) : resolve())));
      });
    const failing = expect(run('a', 'a1')).rejects.toThrow('broken');
    const others = [run('a', 'a2'), run('a', 'a3'), run('a', 'a4'), run('b', 'b1')];
    await settle();
    expect(begun).toEqual(['a1', 'a2', 'b1']);
    ends[0](new Error('broken'));
    await failing;
    await settle();
    expect(begun).toEqual(['a1', 'a2', 'b1', 'a3']);
    for (let index = 1; index < 5; index++) {
      ends[index]();
      await settle();
    }
    await Promise.all(others);
    expect(begun.at(-1)).toBe('a4');
    await expect(atMost.run('a', async () => 'free again')).resolves.toBe('free again');
  });
});
