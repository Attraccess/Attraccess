import { AUDIT_RECORDER } from '../../../audit/recorder/audit-event';
import type { SsoProviderRecord } from '@attraccess/application-models';
import { SSOProviderType } from '@attraccess/application-models';
import { ModuleRef } from '@nestjs/core';
import { Test, TestingModule } from '@nestjs/testing';
import { CookieConfigService } from '../../../common/services/cookie-config.service';
import { LicenseService } from '../../../license/license.service';
import { MetricsService } from '../../../metrics/metrics.service';
import { SettingsService } from '../../../settings/settings.service';
import { ApprovedOriginsService } from '../../../common/security/approved-origins.service';
import { RbacService } from '../../rbac/rbac.service';
import { SsoProviderRolesService } from '../../rbac/sso-provider-roles.service';
import { SsoProviderDeletionController } from './sso-provider-deletion.controller';
import { AuthAuditLogger } from '../../rate-limiting/auth-audit.logger';
import { BruteForceProtectionService } from '../../rate-limiting/brute-force.service';
import { UsersService } from '../../users/users.service';
import { SsoProviderUsersService } from '../../users/sso-provider-users.service';
import { UserPasswordService } from '../../users/user-password.service';
import { AuthService } from '../auth.service';
import { SESSION_STORE } from '../session-store/session-store';
import { SessionService } from '../session.service';
import { SSOLinkTokenService } from './link-token.service';
import { OidcCookieStateStore } from './oidc/oidc-cookie-state-store';
import { SamlLoginCookie } from './saml/saml-login-cookie';
import { SSOOIDCGuard } from './oidc/oidc.guard';
import { SSOController } from './sso.controller';
import { SSOService } from './sso.service';
import { SSO_CONTROLLER_SERVICES } from './sso-controller.services';

const mockMetricsService = {
  authSsoLoginTotal: { inc: jest.fn() },
  authSsoLoginFailuresTotal: { inc: jest.fn() },
};
export function registerSsoControllerFixture() {
  let controller: SSOController;
  let deletionController: SsoProviderDeletionController;

  let ssoService: SSOService;

  let module: TestingModule;

  let cookieConfigService: CookieConfigService;

  let linkTokenService: SSOLinkTokenService;

  /** One recorder port: identity (SSO login) and sso (provisioning) events go through it. */
  const identityAudit = { record: jest.fn().mockResolvedValue({ status: 'recorded' }) };

  const bruteForce = {
    assertIpAllowed: jest.fn(),
    assertAccountAllowed: jest.fn(),
    runAccountAttempt: jest.fn((_userId: number | null, attempt: () => Promise<unknown>) => attempt()),
    recordFailure: jest.fn(),
    recordIpFailure: jest.fn(),
    recordSuccess: jest.fn(),
  };

  const authAudit = { log: jest.fn() };

  /** Holds SSO identity checks; sign-in never touches it. */
  const sessionStore = { putEphemeralState: jest.fn(), takeLogoutState: jest.fn(), getEphemeralState: jest.fn() };

  const ssoAudit = identityAudit;

  const mockSSOProvider: SsoProviderRecord = {
    id: 1,
    name: 'Test Provider',
    type: SSOProviderType.OIDC,
    createdAt: new Date(),
    updatedAt: new Date(),
    oidcConfiguration: {
      id: 1,
      ssoProviderId: 1,
      issuer: 'https://test-issuer.com',
      authorizationURL: 'https://test-issuer.com/auth',
      tokenURL: 'https://test-issuer.com/token',
      userInfoURL: 'https://test-issuer.com/userinfo',
      clientId: 'test-client-id',
      clientSecret: 'test-client-secret',
      roleMappings: {
        'user-manager': ['attraccess_admin'],
      },
      createdAt: new Date(),
      updatedAt: new Date(),
      ssoProvider: null,
    },
  } as unknown as SsoProviderRecord;

  const mockSamlProvider: SsoProviderRecord = {
    id: 2,
    name: 'Test SAML Provider',
    type: SSOProviderType.SAML,
    createdAt: new Date(),
    updatedAt: new Date(),
    samlConfiguration: {
      id: 2,
      ssoProviderId: 2,
      entryPoint: 'https://idp.example.com/sso',
      issuer: 'https://sp.example.com',
      certificate: 'CERT',
      signRequest: false,
      wantAssertionsSigned: false,
      wantAuthnResponseSigned: true,
      forceAuthn: false,
      provisioningSecret: 'saml-secret',
      roleMappings: {
        'billing-manager': ['billing-role'],
      },
      createdAt: new Date(),
      updatedAt: new Date(),
      ssoProvider: null,
    },
  } as unknown as SsoProviderRecord;

  beforeEach(async () => {
    module = await Test.createTestingModule({
      providers: [
        {
          provide: AuthService,
          useValue: {
            userHasSSOAuthentication: jest.fn(),
            findSSOAuthenticationDetail: jest.fn(),
            updateSSOSubject: jest.fn(),
            validateAuthenticationDetails: jest.fn(),
            findUserIdBySSO: jest.fn(),
            addAuthenticationDetails: jest.fn(),
            removeAuthenticationDetails: jest.fn(),
          },
        },
        {
          provide: SessionService,
          useValue: {
            createSession: jest.fn().mockResolvedValue('mock-session-token'),
            // The real SSO-session start: the session, then the `sso_login` audit through `audit`.
            createSsoSession: jest.fn(function (
              this: SessionService,
              ...args: Parameters<SessionService['createSsoSession']>
            ) {
              return SessionService.prototype.createSsoSession.apply(this, args);
            }),
            audit: identityAudit,
            revokeAllUserSessions: jest.fn().mockResolvedValue(undefined),
            removeSessionsOfDeletedUser: jest.fn().mockResolvedValue(undefined),
          },
        },
        {
          provide: SSOService,
          useValue: {
            getAllProviders: jest.fn().mockResolvedValue([mockSSOProvider]),
            getProviderById: jest.fn().mockResolvedValue(mockSSOProvider),
            getProviderByTypeAndIdWithConfiguration: jest.fn().mockResolvedValue(mockSSOProvider),
            createProvider: jest.fn().mockResolvedValue(mockSSOProvider),
            updateProvider: jest.fn().mockResolvedValue(mockSSOProvider),
            deleteProvider: jest
              .fn()
              .mockResolvedValue({ users: { kept: 0, deleted: 0 }, freedUserIds: [], deleted: [] }),
          },
        },
        {
          provide: UsersService,
          useValue: {
            findOne: jest.fn(),
            findOneBySSO: jest.fn(),
            updateOne: jest.fn(),
            deleteOne: jest.fn(),
          },
        },
        {
          provide: RbacService,
          useValue: {
            syncSsoRoles: jest.fn().mockResolvedValue({ added: ['user-manager'], removed: [], updated: [] }),
            getRoles: jest.fn().mockResolvedValue([]),
            getGrantCeiling: jest.fn().mockResolvedValue(new Set()),
            ssoRoleActor: jest.fn().mockResolvedValue({ id: 1, canManageRoles: true, ceiling: new Set() }),
            invalidateAllPermissions: jest.fn(),
          },
        },
        {
          provide: SsoProviderRolesService,
          useValue: { impactOf: jest.fn(), release: jest.fn() },
        },
        { provide: SsoProviderUsersService, useValue: { plan: jest.fn(), release: jest.fn() } },
        {
          provide: UserPasswordService,
          useValue: { isMailConfigured: jest.fn().mockResolvedValue(true), notifySsoAccessRemoved: jest.fn() },
        },
        {
          provide: CookieConfigService,
          useValue: {
            getConfig: jest.fn().mockReturnValue({
              name: 'auth-session',
              httpOnly: true,
              secure: false,
              sameSite: 'lax',
              maxAge: 7 * 24 * 60 * 60 * 1000,
              path: '/',
            }),
            setAuthCookie: jest.fn(),
            clearAuthCookie: jest.fn(),
          },
        },
        {
          // The origins a post-sign-in redirect may go to (ApprovedOriginsService is global in the app).
          provide: ApprovedOriginsService,
          useValue: {
            isApproved: jest.fn(async (origin: string) =>
              ['http://localhost:3000', 'https://app.example', 'https://app.example.com'].includes(origin),
            ),
          },
        },
        {
          provide: SettingsService,
          useValue: {
            getUrl: jest.fn().mockResolvedValue('http://localhost:3000'),
          },
        },
        {
          provide: ModuleRef,
          useValue: {
            get: jest.fn(),
          },
        },
        {
          provide: LicenseService,
          useValue: {
            verifyLicense: jest.fn().mockResolvedValue({
              valid: true,
              payload: { cfg: { modules: ['sso'], usageLimits: {} } },
            }),
          },
        },
        {
          provide: SSOLinkTokenService,
          useValue: {
            verify: jest.fn(),
            issue: jest.fn(),
            assertUsable: jest.fn(),
            reservePasswordAttempt: jest.fn(),
            consume: jest.fn(),
          },
        },
        {
          provide: OidcCookieStateStore,
          useValue: {},
        },
        { provide: SamlLoginCookie, useValue: {} },
        {
          provide: MetricsService,
          useValue: mockMetricsService,
        },
        { provide: AUDIT_RECORDER, useValue: identityAudit },
        { provide: BruteForceProtectionService, useValue: bruteForce },
        { provide: AuthAuditLogger, useValue: authAudit },
        { provide: SESSION_STORE, useValue: sessionStore },
        SSOOIDCGuard,
        ...SSO_CONTROLLER_SERVICES,
      ],
      controllers: [SSOController, SsoProviderDeletionController],
    }).compile();

    controller = module.get<SSOController>(SSOController);
    deletionController = module.get(SsoProviderDeletionController);
    ssoService = module.get<SSOService>(SSOService);
    cookieConfigService = module.get<CookieConfigService>(CookieConfigService);
    linkTokenService = module.get<SSOLinkTokenService>(SSOLinkTokenService);
    identityAudit.record.mockReset().mockResolvedValue({ status: 'recorded' });
    for (const mock of [...Object.values(bruteForce), authAudit.log]) mock.mockClear();
    bruteForce.runAccountAttempt.mockImplementation((_userId, attempt) => attempt());
  });
  return {
    get controller() {
      return controller;
    },
    get deletionController() {
      return deletionController;
    },
    get ssoService() {
      return ssoService;
    },
    get module() {
      return module;
    },
    get cookieConfigService() {
      return cookieConfigService;
    },
    get linkTokenService() {
      return linkTokenService;
    },
    get identityAudit() {
      return identityAudit;
    },
    get bruteForce() {
      return bruteForce;
    },
    get sessionStore() {
      return sessionStore;
    },
    get authAudit() {
      return authAudit;
    },
    get ssoAudit() {
      return ssoAudit;
    },
    get mockSSOProvider() {
      return mockSSOProvider;
    },
    get mockSamlProvider() {
      return mockSamlProvider;
    },
  };
}
