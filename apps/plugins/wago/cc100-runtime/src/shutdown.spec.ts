import { shutdownRuntime } from './shutdown';

describe('shutdownRuntime', () => {
  it('ends the client after the disconnect policies, also when they fail', async () => {
    const calls: string[] = [];
    const errors: unknown[] = [];
    await shutdownRuntime(
      async () => {
        await new Promise((resolve) => setTimeout(resolve, 5));
        calls.push('disconnected');
      },
      async () => {
        calls.push('ended');
      },
      (error) => errors.push(error),
    );
    await shutdownRuntime(
      () => Promise.reject(new Error('read-only state volume')),
      async () => {
        calls.push('ended');
      },
      (error) => errors.push(error),
    );
    expect(calls).toEqual(['disconnected', 'ended', 'ended']);
    expect(errors).toHaveLength(1);
  });

  it('ends the client when the disconnect policies do not finish in time', async () => {
    let ended = false;
    await shutdownRuntime(
      () => new Promise<void>(() => undefined),
      async () => {
        ended = true;
      },
      () => undefined,
      5,
    );
    expect(ended).toBe(true);
  });

  it('finishes before a runtime or client exists', async () => {
    await expect(shutdownRuntime(undefined, undefined, () => undefined)).resolves.toBeUndefined();
  });
});
