import { HttpException, Logger, ServiceUnavailableException, UnauthorizedException } from '@nestjs/common';
import { ExecutionContextHost } from '@nestjs/core/helpers/execution-context-host';
import { MetricsService } from '../../../../metrics/metrics.service';
import { SamlLoginCookie } from './saml-login-cookie';
import { SSOSamlPassportGuard } from './saml-passport.guard';
import { SamlResponseCheck } from './saml-response-check';

describe('SSOSamlPassportGuard', () => {
  const inc = jest.fn();
  const withdraw = jest.fn();
  const guard = new SSOSamlPassportGuard(
    { authSsoLoginFailuresTotal: { inc } } as unknown as MetricsService,
    { withdraw } as unknown as SamlLoginCookie,
  );
  const callback = () => ({ url: '/api/auth/sso/SAML/1/callback', ssoSamlOptions: { phase: 'callback' } });
  const login = () => ({ url: '/api/auth/sso/SAML/1/login?redirectTo=%2F', ssoSamlOptions: { phase: 'login' } });
  const response = { getHeader: jest.fn() };
  const run = (request: object, error: unknown) =>
    guard.handleRequest(error, null, null, new ExecutionContextHost([request, response]));
  const storeError = () => {
    try {
      SamlResponseCheck.storeFailure(new Error('connection terminated'));
    } catch (error) {
      return error;
    }
  };

  beforeEach(() => {
    inc.mockClear();
    withdraw.mockClear();
    jest.spyOn(Logger.prototype, 'warn').mockImplementation(() => undefined);
  });
  afterEach(() => jest.restoreAllMocks());

  describe('on the callback', () => {
    it.each(['InResponseTo is not valid', 'Invalid document signature', 'SAML assertion expired'])(
      'answers a response node-saml refused (%s) with 401 and counts it once as invalid_assertion',
      (message) => {
        const request = callback();
        SamlResponseCheck.validating(request);
        expect(() => run(request, new Error(message))).toThrow(
          new UnauthorizedException('The SAML response was rejected'),
        );
        expect(inc).toHaveBeenCalledTimes(1);
        expect(inc).toHaveBeenCalledWith({ provider_type: 'saml', reason: 'invalid_assertion' });
      },
    );

    it('keeps a shared-store fault during validation as it is', () => {
      const request = callback();
      SamlResponseCheck.validating(request);
      const error = storeError();
      expect(() => run(request, error)).toThrow(error as Error);
      expect(inc).toHaveBeenCalledWith({ provider_type: 'saml', reason: 'provider_error' });
    });

    it('keeps an HTTP error raised during validation, such as an unavailable Valkey', () => {
      const request = callback();
      SamlResponseCheck.validating(request);
      const error = new ServiceUnavailableException('Session storage (Valkey) is unavailable');
      expect(() => run(request, error)).toThrow(error);
    });

    it('keeps a fault after the response was accepted (account work) as a server error', () => {
      const request = callback();
      SamlResponseCheck.validating(request);
      SamlResponseCheck.validated(request);
      const error = new Error('database gone');
      expect(() => run(request, error)).toThrow(error);
      expect(inc).toHaveBeenCalledWith({ provider_type: 'saml', reason: 'provider_error' });
    });

    it('keeps a fault before node-saml saw the response, such as unusable provider settings', () => {
      const error = new Error('Failed to decrypt the signing key');
      expect(() => run(callback(), error)).toThrow(error);
      expect(inc).toHaveBeenCalledWith({ provider_type: 'saml', reason: 'provider_error' });
    });

    it('keeps a fault building the node-saml instance as a server error', () => {
      const request = callback();
      SamlResponseCheck.validating(request);
      SamlResponseCheck.reset(request);
      const error = new Error('idpCert is required');
      expect(() => run(request, error)).toThrow(error);
      expect(inc).toHaveBeenCalledWith({ provider_type: 'saml', reason: 'provider_error' });
    });

    it('never clears the sign-in cookie itself (SSOSamlGuard already did)', () => {
      const request = callback();
      SamlResponseCheck.validating(request);
      expect(() => run(request, new Error('InResponseTo is not valid'))).toThrow(HttpException);
      expect(withdraw).not.toHaveBeenCalled();
    });
  });

  describe('on the login start', () => {
    it('withdraws the new sign-in cookie when the start fails, for example with the store unavailable', () => {
      const request = login();
      SamlResponseCheck.validating(request);
      const error = new ServiceUnavailableException('Session storage (Valkey) is unavailable');
      expect(() => run(request, error)).toThrow(error);
      expect(withdraw).toHaveBeenCalledWith(response);
    });

    it('does not turn a plain fault into 401', () => {
      const request = login();
      SamlResponseCheck.validating(request);
      const error = new Error('could not sign the AuthnRequest');
      expect(() => run(request, error)).toThrow(error);
      expect(withdraw).toHaveBeenCalledWith(response);
    });
  });
});
