import { CanActivate, ExecutionContext, Injectable } from '@nestjs/common';
import { AuthGuard } from '@nestjs/passport';

/**
 * Signs the caller in when the request carries a valid session or API token and lets everyone else through
 * anonymously, for public routes that show signed-in callers more.
 */
@Injectable()
export class OptionalSessionGuard extends AuthGuard('session') implements CanActivate {
  override async canActivate(context: ExecutionContext): Promise<boolean> {
    try {
      await super.canActivate(context);
    } catch {
      // Whatever kept the sign-in from succeeding, the route stays public: no `request.user` is set.
    }
    return true;
  }
}
