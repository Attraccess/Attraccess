import {
  CallHandler,
  ExecutionContext,
  Injectable,
  Logger,
  NestInterceptor,
  UnauthorizedException,
  ForbiddenException,
} from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { catchError, from, mergeMap, Observable, throwError } from 'rxjs';
import { Request, Response } from 'express';
import { PasswordPolicyViolationException } from '../password-policy/password-policy.errors';
import { BruteForceProtectionService } from './brute-force.service';
import type { RateLimitScope } from './brute-force-policy';
import { AuthAuditLogger, AuthAuditOutcome, AuthAuditType } from './auth-audit.logger';
import { isServerFailure } from './auth-failure';
import { AccountLockedException, MailboxLimitReachedException, TooManyAuthAttemptsException } from './exceptions';
import {
  AUTH_RATE_LIMIT_METADATA,
  AUTH_RATE_LIMIT_OPTIONS_METADATA,
  AuthRateLimitOptions,
} from './rate-limit.decorator';
import { resolveIp, setRetryAfter } from './login.rate-limit.guard';

@Injectable()
export class AuthRateLimitInterceptor implements NestInterceptor {
  private readonly logger = new Logger(AuthRateLimitInterceptor.name);

  constructor(
    private readonly bruteForce: BruteForceProtectionService,
    private readonly audit: AuthAuditLogger,
    private readonly reflector: Reflector,
  ) {}

  async intercept(context: ExecutionContext, next: CallHandler): Promise<Observable<unknown>> {
    const scope = this.reflector.get<RateLimitScope>(AUTH_RATE_LIMIT_METADATA, context.getHandler());
    if (!scope) {
      return next.handle();
    }
    const { clearFailuresOnSuccess = true, countAddressOnly = false } =
      this.reflector.get<AuthRateLimitOptions>(AUTH_RATE_LIMIT_OPTIONS_METADATA, context.getHandler()) ?? {};

    const request = context.switchToHttp().getRequest<Request>();
    const response = context.switchToHttp().getResponse<Response>();
    const ip = resolveIp(request);
    const auditType = scopeToAuditType(scope);
    const userId = extractUserIdFromRequest(request, scope);

    try {
      await this.bruteForce.assertIpAllowed(scope, ip);
    } catch (error) {
      setRetryAfter(response, error);
      await this.audit.log({ type: auditType, outcome: 'rate_limited', ip, userId, reason: 'ip_throttled' });
      throw error;
    }

    return next.handle().pipe(
      mergeMap((value) => {
        if (clearFailuresOnSuccess) {
          this.bruteForce
            .recordSuccess(scope, ip, userId)
            .catch((err) => this.logger.error(`recordSuccess failed for scope=${scope}`, err as Error));
        }
        return from(Promise.resolve(this.audit.log({ type: auditType, outcome: 'success', ip, userId }))).pipe(
          mergeMap(() => [value]),
        );
      }),
      catchError((err: unknown) => {
        if (err instanceof MailboxLimitReachedException) {
          setRetryAfter(response, err);
          return throwError(() => err);
        }
        // Someone picking a password the rules refuse is not guessing anything: no failure, and no `auth.failed` line.
        if (err instanceof PasswordPolicyViolationException) return throwError(() => err);
        if (!isServerFailure(err)) {
          const counted = countAddressOnly
            ? this.bruteForce.recordIpFailure(scope, ip)
            : this.bruteForce.recordFailure(scope, ip, userId);
          counted.catch((recErr) => this.logger.error(`recordFailure failed for scope=${scope}`, recErr as Error));
        }
        setRetryAfter(response, err);
        return from(
          Promise.resolve(
            this.audit.log({
              type: auditType,
              outcome: classifyOutcome(err),
              ip,
              userId,
              reason: errorName(err),
            }),
          ),
        ).pipe(mergeMap(() => throwError(() => err)));
      }),
    );
  }
}

// A Record, so adding a scope without an audit type fails to compile instead of falling through to a wrong label.
const SCOPE_AUDIT_TYPES: Record<RateLimitScope, AuthAuditType> = {
  login: 'login',
  register: 'register',
  password_reset_request: 'password_reset_request',
  verification_email_resend: 'verification_email_resend',
  unverified_email_change: 'unverified_email_change',
  password_reset_complete: 'password_reset_complete',
  delete_account_confirm: 'delete_account_confirm',
  link_check: 'link_check',
  sso_link_account: 'sso_link_account',
  sso_provisioning: 'sso_provisioning',
};

function scopeToAuditType(scope: RateLimitScope): AuthAuditType {
  return SCOPE_AUDIT_TYPES[scope];
}

function extractUserIdFromRequest(request: Request, scope: RateLimitScope): number | null {
  if (scope !== 'password_reset_complete') return null;
  const raw = (request.params as { userId?: string } | undefined)?.userId;
  if (!raw) return null;
  const parsed = parseInt(raw, 10);
  return Number.isFinite(parsed) ? parsed : null;
}

function classifyOutcome(error: unknown): AuthAuditOutcome {
  if (error instanceof TooManyAuthAttemptsException) return 'rate_limited';
  if (error instanceof AccountLockedException) return 'account_locked';
  if (error instanceof UnauthorizedException) return 'invalid_credentials';
  if (error instanceof ForbiddenException) return 'invalid_token';
  if (isServerFailure(error)) return 'dependency_failure';
  return 'invalid_input';
}

function errorName(error: unknown): string {
  if (error && typeof error === 'object' && 'name' in error) {
    return String((error as { name: string }).name);
  }
  return 'Error';
}
