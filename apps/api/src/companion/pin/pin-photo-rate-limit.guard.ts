import { CanActivate, ExecutionContext, Injectable } from '@nestjs/common';
import type { Request } from 'express';
import { KeyedFixedWindowLimiter } from '../../common/rate-limiting/keyed-fixed-window-limiter';
import { addressBucket } from '../../device-enrollment/client-address';
import { resolveIp } from '../../users-and-auth/rate-limiting/login.rate-limit.guard';

/** Many iPads may share one address; an iPad uploads at most 40 photos an hour. */
const LIMIT = { limit: 300, windowMs: 60_000 };

/** Bounds how often one address can make the server look up an upload token. Counted per API node. */
@Injectable()
export class PinPhotoRateLimitGuard implements CanActivate {
  private readonly limiter = new KeyedFixedWindowLimiter({ upload: LIMIT });

  canActivate(context: ExecutionContext): boolean {
    this.limiter.hit(context, 'upload', addressBucket(resolveIp(context.switchToHttp().getRequest<Request>())));
    return true;
  }
}
