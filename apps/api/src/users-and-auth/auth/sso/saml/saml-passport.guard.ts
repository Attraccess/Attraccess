import { ExecutionContext, Injectable, Logger } from '@nestjs/common';
import { AuthGuard } from '@nestjs/passport';
import type { Response } from 'express';
import { SSOProviderType } from '@attraccess/application-models';
import { MetricsService } from '../../../../metrics/metrics.service';
import {
  classifySsoFailureReason,
  isAccountLinkingFailure,
  isSsoFailureMetricRecorded,
  recordSsoLoginFailure,
} from '../sso-metrics';
import { oneLogLine } from '../one-log-line';
import { assertSsoIdentityCheckAnswered } from '../../identity-check/sso-identity-check.exception-filter';
import { SamlLoginCookie } from './saml-login-cookie';
import { SamlResponseCheck, SamlResponseRejectedException } from './saml-response-check';
import { SSOSamlRequest } from './saml.types';

@Injectable()
export class SSOSamlPassportGuard extends AuthGuard('sso-saml') {
  private readonly logger = new Logger(SSOSamlPassportGuard.name);

  constructor(
    private readonly metricsService: MetricsService,
    private readonly loginCookie: SamlLoginCookie,
  ) {
    super();
  }

  handleRequest<TUser = unknown>(
    err: unknown,
    user: TUser,
    info: unknown,
    context: ExecutionContext,
    status?: unknown,
  ): TUser {
    const http = context.switchToHttp();
    const request = http.getRequest<SSOSamlRequest | undefined>();
    const phase = request?.ssoSamlOptions?.phase;

    if (err && phase === 'login') {
      // The identity provider was never asked, so the sign-in cookie SSOSamlGuard just set names nothing.
      const response = http.getResponse<Response | undefined>();
      if (typeof response?.getHeader === 'function') this.loginCookie.withdraw(response);
    }

    assertSsoIdentityCheckAnswered(request, err, user, this.logger);

    if (phase === 'callback' && SamlResponseCheck.isRefused(request, err)) {
      // A refused response is a failed sign-in, not a server fault.
      this.logger.warn(`Rejected SAML response: ${oneLogLine(err.message)}`);
      recordSsoLoginFailure(this.metricsService, SSOProviderType.SAML, 'invalid_assertion', this.logger);
      throw new SamlResponseRejectedException();
    }

    if ((err || !user) && !isAccountLinkingFailure(err) && !isSsoFailureMetricRecorded(err)) {
      recordSsoLoginFailure(
        this.metricsService,
        SSOProviderType.SAML,
        classifySsoFailureReason(err ?? info ?? status),
        this.logger,
      );
    }

    return super.handleRequest(err, user, info, context, status) as TUser;
  }
}
