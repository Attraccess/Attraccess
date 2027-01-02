import { Strategy } from 'passport-local';
import { PassportStrategy } from '@nestjs/passport';
import { BadRequestException, Injectable } from '@nestjs/common';
import { Request } from 'express';
import { AuthService } from '../auth/auth.service';
import { AuthenticationType, type AuthenticatedSessionUser } from '@attraccess/application-models';
import { TwoFactorService } from '../auth/two-factor.service';
import { assertLoginInput } from '../rate-limiting/login-input';
import { UnknownUserOrPasswordException } from '../auth/errors/unknownUserOrPassword.exception';

@Injectable()
export class LocalStrategy extends PassportStrategy(Strategy) {
  constructor(
    private authService: AuthService,
    private twoFactorService: TwoFactorService,
  ) {
    super({ passReqToCallback: true });
  }

  async validate(request: Request, username: string, password: string): Promise<AuthenticatedSessionUser> {
    assertLoginInput(request);
    username = username.trim();
    if (username.length === 0) {
      throw new BadRequestException('Username cannot be empty');
    }

    const user = await this.authService.getUserByLoginIdentifierAndAuthenticationDetails(username, {
      type: AuthenticationType.LOCAL_PASSWORD,
      details: {
        password,
      },
    });

    if (!user) {
      throw new UnknownUserOrPasswordException();
    }

    const userAgent = request?.headers?.['user-agent'];
    await this.twoFactorService.assertTwoFactorForLogin(
      user,
      request?.body?.twoFactorCode,
      request?.body?.recoveryCode,
      {
        actor: { id: user.id, authenticationMethod: 'session' },
        request: { ipAddress: request?.ip, userAgent: typeof userAgent === 'string' ? userAgent : undefined },
      },
    );

    return user;
  }
}
