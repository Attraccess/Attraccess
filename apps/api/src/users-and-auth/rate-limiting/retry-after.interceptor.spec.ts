import { ExecutionContextHost } from '@nestjs/core/helpers/execution-context-host';
import { lastValueFrom, of, throwError } from 'rxjs';
import { AccountLockedException } from './exceptions';
import { RetryAfterInterceptor } from './retry-after.interceptor';

describe('RetryAfterInterceptor', () => {
  const response = { setHeader: jest.fn() };
  const context = new ExecutionContextHost([{}, response]);
  const run = (result: ReturnType<typeof of>) =>
    lastValueFrom(new RetryAfterInterceptor().intercept(context, { handle: () => result }));

  it('tells a locked account how long to wait and leaves other answers alone', async () => {
    const locked = new AccountLockedException(60);
    await expect(run(throwError(() => locked))).rejects.toBe(locked);
    expect(response.setHeader).toHaveBeenCalledWith('Retry-After', expect.anything());

    response.setHeader.mockClear();
    await expect(run(throwError(() => new Error('other')))).rejects.toThrow('other');
    await expect(run(of('fine'))).resolves.toBe('fine');
    expect(response.setHeader).not.toHaveBeenCalled();
  });
});
