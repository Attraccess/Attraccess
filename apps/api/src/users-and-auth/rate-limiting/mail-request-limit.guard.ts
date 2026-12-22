import {
  applyDecorators,
  CanActivate,
  ExecutionContext,
  Injectable,
  SetMetadata,
  UnauthorizedException,
  UseGuards,
} from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import type { Request, Response } from 'express';
import { addressBucket } from '../../device-enrollment/client-address';
import { resolveIp, setRetryAfter } from './login.rate-limit.guard';
import { MailRequestLimitService, type MailSenderLimit } from './mail-request-limit.service';

const MAIL_SENDER_LIMIT_METADATA = 'mail_sender_limit';

/** Counts every request of the sender, successful or not, before the interceptors and the handler run. */
@Injectable()
export class MailRequestLimitGuard implements CanActivate {
  constructor(
    private readonly limits: MailRequestLimitService,
    private readonly reflector: Reflector,
  ) {}

  canActivate(context: ExecutionContext): boolean {
    const limit = this.reflector.get<MailSenderLimit>(MAIL_SENDER_LIMIT_METADATA, context.getHandler());
    const request = context.switchToHttp().getRequest<Request & { user?: { id: number } }>();
    try {
      this.limits.countRequest(
        limit,
        limit === 'ownAccount' ? signedInUser(request) : addressBucket(resolveIp(request)),
      );
    } catch (error) {
      setRetryAfter(context.switchToHttp().getResponse<Response>(), error);
      throw error;
    }
    return true;
  }
}

function signedInUser(request: { user?: { id: number } }): string {
  if (!request.user) throw new UnauthorizedException();
  return String(request.user.id);
}

/**
 * Limits how often one sender may call a route that sends mail. Guards run from the lowest decorator up: with
 * `ownAccount`, put this above `@SessionAuth()` so the user is known.
 */
export const LimitMailRequests = (limit: MailSenderLimit): MethodDecorator =>
  applyDecorators(SetMetadata(MAIL_SENDER_LIMIT_METADATA, limit), UseGuards(MailRequestLimitGuard));
