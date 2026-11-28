import { ExecutionContext, Injectable, Logger, UnauthorizedException } from '@nestjs/common';
import { AuthGuard } from '@nestjs/passport';
import type { Request, Response } from 'express';
import { SSOProviderType } from '@attraccess/application-models';
import { MetricsService } from '../../../../metrics/metrics.service';
import {
  classifySsoFailureReason,
  isAccountLinkingFailure,
  isSsoFailureMetricRecorded,
  recordSsoLoginFailure,
} from '../sso-metrics';
import { SamlLoginCookie } from './saml-login-cookie';
import { isRefusedSamlResponse } from './saml-response-check';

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
    const request = http.getRequest<Request | undefined>();
    const path = typeof request?.url === 'string' ? new URL(request.url, 'http://placeholder').pathname : '';

    if (err && path.endsWith('/login')) {
      // The identity provider was never asked, so the sign-in cookie SSOSamlGuard just set names nothing.
      const response = http.getResponse<Response | undefined>();
      if (typeof response?.getHeader === 'function') this.loginCookie.withdraw(response);
    }

    if (path.endsWith('/callback') && isRefusedSamlResponse(request, err)) {
      // A refused response is a failed sign-in, not a server fault.
      this.logger.warn(`Rejected SAML response: ${err.message}`);
      recordSsoLoginFailure(this.metricsService, SSOProviderType.SAML, 'invalid_assertion', this.logger);
      throw new UnauthorizedException('The SAML response was rejected');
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
