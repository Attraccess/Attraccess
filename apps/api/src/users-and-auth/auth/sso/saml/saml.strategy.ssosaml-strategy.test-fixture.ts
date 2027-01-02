import { withSignInProvisioning } from '../oidc/oidc.strategy.ssooidcstrategy-claim-path-resolution.test-fixture';
import type { SsoSamlConfigurationRecord } from '@attraccess/application-models';
import { ModuleRef } from '@nestjs/core';
import { MetricsService } from '../../../../metrics/metrics.service';
import { RbacService } from '../../../rbac/rbac.service';
import { UsersService } from '../../../users/users.service';
import { AuthService } from '../../auth.service';
import { SsoEmailLinker } from '../account-resolution/sso-email-linker.service';
import { SsoAccountResolver } from '../account-resolution/sso-account-resolver.service';
import { SSOService } from '../sso.service';
import { SSOSamlRequest } from './saml.types';

export type SamlProfile = Record<string, unknown>;
/** The AuthnRequest ID of the sign-in {@link registerSsosamlStrategyFixture} requests answer. */
export const SAML_TEST_REQUEST_ID = '_fixture-request';
/** ModuleRef whose SsoAccountResolver is the real one, running on the given users/auth mocks. */
export function buildSamlModuleRef(deps: {
  users: object;
  auth?: object;
  rbac?: unknown;
  sso?: unknown;
  audit?: unknown;
  metrics?: unknown;
}): ModuleRef {
  const auth = deps.auth ?? { findUserIdBySSO: jest.fn().mockResolvedValue(null), addAuthenticationDetails: jest.fn() };
  const withTransaction = (work: (manager: unknown) => unknown) => work({});
  const resolver = new SsoAccountResolver(
    { recordCreatedUser: jest.fn(), withTransaction, ...deps.users } as unknown as UsersService,
    auth as AuthService,
    { tryLink: async () => null } as unknown as SsoEmailLinker,
  );
  const byToken = new Map<unknown, unknown>([
    [SsoAccountResolver, resolver],
    [UsersService, deps.users],
    [AuthService, auth],
    [RbacService, deps.rbac ?? null],
    [SSOService, withSignInProvisioning(deps.sso as object | undefined, deps.audit)],
    [MetricsService, deps.metrics],
  ]);
  return { get: jest.fn((token: unknown) => byToken.get(token)) } as unknown as ModuleRef;
}

export function registerSsosamlStrategyFixture() {
  const buildRequest = (providerId: number, emailKey: string): SSOSamlRequest => {
    const samlConfiguration = {
      entryPoint: 'https://idp.example.com/sso',
      issuer: 'https://sp.example.com',
      certificate: 'CERTIFICATE',
      signRequest: false,
      wantAssertionsSigned: false,
      wantAuthnResponseSigned: true,
      forceAuthn: false,
      emailAttributeKeys: [emailKey],
      ssoProviderId: providerId,
    } as SsoSamlConfigurationRecord;

    return {
      ssoSamlOptions: {
        phase: 'callback',
        providerId,
        samlConfiguration,
        callbackUrl: `https://api.example.com/auth/sso/SAML/${providerId}/callback`,
        loginState: {
          providerId,
          requestId: SAML_TEST_REQUEST_ID,
          relayState: 'relay-handle',
          redirectTo: 'https://app.example.com/',
          expiresAt: Date.now() + 60_000,
        },
      },
    } as SSOSamlRequest;
  };
  return {
    get buildRequest() {
      return buildRequest;
    },
  };
}
