import { Injectable, ExecutionContext, HttpException, UnauthorizedException, Logger } from '@nestjs/common';
import { AuthGuard } from '@nestjs/passport';

/**
 * The user each request was signed in as by this guard. A route gated by a license runs the sign-in twice (once inside
 * `LicenseGuard`, once as its own guard); the second run reuses the first instead of authenticating again. Only a
 * user this guard itself accepted counts: a `request.user` set anywhere else does not match the stored one.
 */
const signedInRequests = new WeakMap<object, unknown>();

@Injectable()
export class DualAuthGuard extends AuthGuard('session') {
  private readonly logger = new Logger(DualAuthGuard.name);

  /**
   * Handles authentication requests using the session strategy
   * Supports both cookie and Authorization header authentication
   * Priority: Authorization header > Cookie
   */
  async canActivate(context: ExecutionContext): Promise<boolean> {
    const request = context.switchToHttp().getRequest();
    if (request?.user && signedInRequests.get(request) === request.user) {
      return true;
    }

    try {
      const result = await super.canActivate(context);
      return result as boolean;
    } catch (error) {
      this.logger.debug(`Authentication failed: ${error.message}`);

      // Re-throw with consistent error message for both cookie and header failures
      if (error instanceof UnauthorizedException) {
        throw new UnauthorizedException('Authentication required');
      }

      throw error;
    }
  }

  /**
   * Handles authentication errors with proper error messages
   */
  handleRequest<TUser = unknown>(err: unknown, user: unknown, info: unknown, context: ExecutionContext): TUser {
    // A server-side failure (e.g. 503 while the session store is unreachable) is not a failed sign-in.
    if (err instanceof HttpException && err.getStatus() >= 500) {
      throw err;
    }

    if (err || !user) {
      const request = context.switchToHttp().getRequest();
      const hasAuthHeader = request.headers.authorization?.startsWith('Bearer ');
      const hasCookie = request.cookies?.['auth-session'];

      let errorMessage = 'Authentication required';

      if (hasAuthHeader) {
        errorMessage = 'Invalid or expired authorization token';
      } else if (hasCookie) {
        errorMessage = 'Invalid or expired session cookie';
      }

      this.logger.debug(`Authentication failed: ${errorMessage}`);
      throw new UnauthorizedException(errorMessage);
    }

    signedInRequests.set(context.switchToHttp().getRequest(), user);
    return user as TUser;
  }
}
