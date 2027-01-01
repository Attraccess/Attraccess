import { Inject, Injectable, Logger } from '@nestjs/common';
import { randomUUID } from 'node:crypto';
import { AUDIT_RECORDER, AuditRecorder } from '../../audit/recorder/audit-event';
import type { AuthenticationMethod } from '@attraccess/application-models';

export type AuthAuditType =
  | 'login'
  | 'register'
  | 'password_reset_request'
  | 'verification_email_resend'
  | 'unverified_email_change'
  | 'password_reset_complete'
  | 'delete_account_confirm'
  | 'link_check'
  | 'api_token'
  | 'sso_link_account'
  | 'sso_provisioning';

export type AuthAuditOutcome =
  | 'success'
  | 'invalid_credentials'
  | 'account_locked'
  | 'rate_limited'
  | 'two_factor_required'
  | 'two_factor_invalid'
  | 'email_not_verified'
  | 'account_disabled'
  | 'invalid_token'
  | 'invalid_input'
  | 'unknown_user'
  | 'dependency_failure';

export interface AuthAuditFields {
  type: AuthAuditType;
  outcome: AuthAuditOutcome;
  ip: string;
  userId?: number | null;
  username?: string | null;
  authenticationMethod?: AuthenticationMethod;
  apiTokenId?: number | null;
  reason?: string;
}

/**
 * The one way guards, interceptors and Passport strategies record authentication events: a log line plus an
 * identity-domain audit event. Nothing at the HTTP edge injects the audit recorder directly.
 */
@Injectable()
export class AuthAuditLogger {
  private readonly logger = new Logger('AuthAudit');

  constructor(@Inject(AUDIT_RECORDER) private readonly audit: AuditRecorder) {}

  async log(fields: AuthAuditFields): Promise<void> {
    const line = formatLine(fields);
    if (fields.outcome === 'success') {
      this.logger.log(line);
    } else {
      this.logger.warn(line);
    }

    const action = actionFor(fields.type);
    if (!action) return;
    const reason = fields.outcome === 'success' ? undefined : fields.outcome;
    await this.audit.record({
      domain: 'identity',
      action: `identity.${action}`,
      operationId: randomUUID(),
      outcome: fields.outcome === 'success' ? 'succeeded' : 'failed',
      actor: { id: fields.userId ?? null, authenticationMethod: null },
      subject: { type: 'identity.user', id: fields.userId ?? null },
      details: reason ? { reason } : {},
      request: { ipAddress: fields.ip },
    });
  }
}

function actionFor(type: AuthAuditType) {
  if (type === 'login') return 'login' as const;
  if (type === 'register') return 'registration' as const;
  if (type === 'password_reset_request') return 'password_reset_requested' as const;
  if (type === 'verification_email_resend') return 'verification_email_resent' as const;
  if (type === 'password_reset_complete') return 'password_reset_completed' as const;
  if (type === 'sso_link_account') return 'sso_account_link' as const;
  return null;
}

function formatLine(fields: AuthAuditFields): string {
  const parts: string[] = [];
  const prefix = fields.outcome === 'success' ? 'auth.success' : 'auth.failed';
  parts.push(prefix);
  parts.push(`type=${fields.type}`);
  parts.push(`outcome=${fields.outcome}`);
  parts.push(`ip=${sanitize(fields.ip)}`);
  parts.push(`user_id=${fields.userId == null ? '-' : String(fields.userId)}`);
  const username = fields.username?.includes('@') ? '[redacted]' : (fields.username ?? '-');
  parts.push(`username=${sanitize(username)}`);
  parts.push(`auth_method=${fields.authenticationMethod ?? 'anonymous'}`);
  parts.push(`api_token_id=${fields.apiTokenId == null ? '-' : String(fields.apiTokenId)}`);
  parts.push(`ts=${new Date().toISOString()}`);
  if (fields.reason) {
    parts.push(`reason=${sanitize(fields.reason)}`);
  }
  return parts.join(' ');
}

/** Control characters go too: log readers such as fail2ban treat more of them as white space than JavaScript does. */
function sanitize(value: string): string {
  return String(value).replace(/[\s\p{Cc}"]+/gu, '_');
}
