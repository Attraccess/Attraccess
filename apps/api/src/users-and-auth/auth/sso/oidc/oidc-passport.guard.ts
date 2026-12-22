import { ExecutionContext, Injectable, Logger } from '@nestjs/common';
import { AuthGuard } from '@nestjs/passport';
import { SSOProviderType } from '@attraccess/application-models';
import { MetricsService } from '../../../../metrics/metrics.service';
import {
  classifySsoFailureReason,
  isAccountLinkingFailure,
  isSsoFailureMetricRecorded,
  recordSsoLoginFailure,
} from '../sso-metrics';
import { SsoIdentityCheckFailedException } from '../../identity-check/sso-identity-check.exception-filter';
import { pendingSsoIdentityCheck } from '../../identity-check/sso-identity-check-request';

@Injectable()
export class SSOOIDCPassportGuard extends AuthGuard('sso-oidc') {
  private readonly logger = new Logger(SSOOIDCPassportGuard.name);

  constructor(private readonly metricsService: MetricsService) {
    super();
  }

  handleRequest<TUser = unknown>(
    err: unknown,
    user: TUser,
    info: unknown,
    context: ExecutionContext,
    status?: unknown,
  ): TUser {
    const identityCheck = pendingSsoIdentityCheck(context.switchToHttp().getRequest());
    if (identityCheck && (err || !user)) {
      this.logger.warn(
        `SSO identity check of user ${identityCheck.userId} failed: ${(err as Error | null)?.message ?? 'refused by the provider'}`,
      );
      throw new SsoIdentityCheckFailedException(identityCheck);
    }

    if ((err || !user) && !isAccountLinkingFailure(err) && !isSsoFailureMetricRecorded(err)) {
      recordSsoLoginFailure(
        this.metricsService,
        SSOProviderType.OIDC,
        classifySsoFailureReason(err ?? info ?? status),
        this.logger,
      );
    }

    return super.handleRequest(err, user, info, context, status) as TUser;
  }
}
