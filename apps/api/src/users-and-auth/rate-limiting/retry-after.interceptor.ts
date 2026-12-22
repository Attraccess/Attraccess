import { CallHandler, ExecutionContext, Injectable, NestInterceptor } from '@nestjs/common';
import type { Response } from 'express';
import { catchError, Observable, throwError } from 'rxjs';
import { setRetryAfter } from './login.rate-limit.guard';

/** Sets `Retry-After` when a handler refuses with 429, for routes without an `@AuthRateLimit` scope. */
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
