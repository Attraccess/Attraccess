import { Injectable, ExecutionContext, HttpException, UnauthorizedException, Logger } from '@nestjs/common';
import { AuthGuard } from '@nestjs/passport';

/**
 * The user each HTTP request was signed in as by a full run of this guard. A route whose sign-in runs twice (once
 * inside another guard that must sign the caller in first, such as the host's license guard, once as its own guard)
 * reuses the first run instead of authenticating again. Only a user that passport's session strategy accepted in this
 * guard counts: a `request.user` set anywhere else, or swapped in later, does not match the stored one.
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
    // HTTP only: on a long-lived connection (websocket) the request object outlives a revoked session.
    const request = context.getType() === 'http' ? context.switchToHttp().getRequest() : undefined;
    if (request?.user && signedInRequests.get(request) === request.user) {
      return true;
    }

    try {
      const result = (await super.canActivate(context)) as boolean;
      if (result && request?.user) {
        signedInRequests.set(request, request.user);
      }
      return result;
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

    return user as TUser;
  }
}
