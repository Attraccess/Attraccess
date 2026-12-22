import { UnauthorizedException } from '@nestjs/common';
import { auditOriginOf } from '../../../audit/recorder/audit-event';
import { requestOrigin } from '../passkey/request-origin';
import type { SessionAuthenticatedRequest } from '../session-request';
import type { IdentityCheckCaller } from './self-identity-check.service';

/** The caller of a session-only route, as the identity check needs it. */
export function identityCheckCallerOf(request: SessionAuthenticatedRequest): IdentityCheckCaller {
  if (!request.authSession) throw new UnauthorizedException();
  return {
    userId: request.user.id,
    sessionId: request.authSession.id,
    requestOrigin: requestOrigin(request),
    origin: auditOriginOf(request),
  };
}
