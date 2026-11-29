import { ExecutionContext, UnauthorizedException } from '@nestjs/common';
import { AuthGuard } from '@nestjs/passport';

import { OptionalSessionGuard } from './optional-session.guard';

describe('OptionalSessionGuard', () => {
  const sessionGuard = AuthGuard('session').prototype;
  const context = {} as ExecutionContext;

  afterEach(() => jest.restoreAllMocks());

  it('runs the session sign-in and lets the signed-in caller through', async () => {
    const signIn = jest.spyOn(sessionGuard, 'canActivate').mockResolvedValue(true);

    await expect(new OptionalSessionGuard().canActivate(context)).resolves.toBe(true);
    expect(signIn).toHaveBeenCalledWith(context);
  });

  it('lets a caller through who cannot be signed in', async () => {
    jest.spyOn(sessionGuard, 'canActivate').mockRejectedValue(new UnauthorizedException());

    await expect(new OptionalSessionGuard().canActivate(context)).resolves.toBe(true);
  });
});
