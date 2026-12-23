import { CallHandler, ExecutionContext, Injectable, NestInterceptor } from '@nestjs/common';
import type { Response } from 'express';
import { Observable, catchError, throwError } from 'rxjs';
import { setRetryAfter } from './login.rate-limit.guard';

/**
 * Tells the client how long to wait when a handler answers that the account is locked or a limit is reached, for routes
 * without an `@AuthRateLimit` scope.
 */
@Injectable()
export class RetryAfterInterceptor implements NestInterceptor {
  intercept(context: ExecutionContext, next: CallHandler): Observable<unknown> {
    return next.handle().pipe(
      catchError((error: unknown) => {
        setRetryAfter(context.switchToHttp().getResponse<Response>(), error);
        return throwError(() => error);
      }),
    );
  }
}
