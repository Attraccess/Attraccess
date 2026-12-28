import { SsoLogoutService } from './auth/sso/sso-logout.service';
import { SsoLogoutController } from './auth/sso/sso-logout.controller';
import { OidcTokenVerifier } from './auth/sso/oidc/oidc-token-verifier.service';
import { OidcSessionResyncer } from './auth/sso/oidc/oidc-session-resyncer';
import { SsoSessionPermissionSyncService } from './auth/sso/session-permission-sync.service';
import { SESSION_PERMISSION_RESYNCERS, SessionPermissionSync } from './auth/sso/session-permission-sync';
import { Module } from '@nestjs/common';

import { PassportModule } from '@nestjs/passport';

// Services and Controllers
import { AuthController } from './auth/auth.controller';

import { AuthService } from './auth/auth.service';
import { SsoEmailLinker } from './auth/sso/account-resolution/sso-email-linker.service';
import { SsoAccountResolver } from './auth/sso/account-resolution/sso-account-resolver.service';

import { SessionService } from './auth/session.service';

import { TwoFactorController } from './auth/two-factor.controller';

import { SignupDomainService } from './users/signup-domain.service';

import { UserInvitationService } from './users/user-invitation.service';

import { UserInvitationsController } from './users/user-invitations.controller';

import { UserPasswordService } from './users/user-password.service';

import { UserPermissionsController } from './users/user-permissions.controller';

import { UserPermissionsService } from './users/user-permissions.service';
import { UserAdministrationService } from './users/user-administration.service';
import { OwnAccountService } from './users/own-account.service';
import { CurrentPasswordCheckService } from './auth/identity-check/current-password-check.service';
import { SelfIdentityCheckController } from './auth/identity-check/self-identity-check.controller';
import { SelfIdentityCheckService } from './auth/identity-check/self-identity-check.service';
import { PasskeyConfirmationService } from './auth/identity-check/passkey-confirmation.service';
import { SsoIdentityCheckExceptionFilter } from './auth/identity-check/sso-identity-check.exception-filter';

import { UserProfileController } from './users/user-profile.controller';

import { UserRegistrationService } from './users/user-registration.service';
import { UnverifiedEmailChangeService } from './users/unverified-email-change.service';

import { UsersAdminController } from './users/users-admin.controller';

import { UsersRegistrationController } from './users/users-registration.controller';

import { UsersService } from './users/users.service';
import { SsoProviderUsersService } from './users/sso-provider-users.service';
import { SsoDisconnectService } from './users/sso-disconnect.service';
import { UserSsoLinkController } from './users/user-sso-link.controller';

// Strategies
import { LocalStrategy } from './strategies/local.strategy';

import { SessionStrategy } from './strategies/session.strategy';

import { RbacController } from './rbac/rbac.controller';

import { RbacModule } from './rbac/rbac.module';

// Constants and Entities

import { APP_INTERCEPTOR, ModuleRef } from '@nestjs/core';

import { CookieConfigService } from '../common/services/cookie-config.service';

import { EmailModule } from '../email/email.module';

import { EncryptionModule } from '../encryption/encryption.module';

import { LicenseModule } from '../license/license.module';

import { NotificationsModule } from '../notifications/notifications.module';

import { SettingsModule } from '../settings/settings.module';

import { SettingsService } from '../settings/settings.service';

import { ApiTokenRequestRateLimitInterceptor } from './auth/api-token/api-token-request-rate-limit.interceptor';

import { ApiTokenRequestRateLimitService } from './auth/api-token/api-token-request-rate-limit.service';

import { ApiTokenController } from './auth/api-token/api-token.controller';

import { ApiTokenService } from './auth/api-token/api-token.service';

import { PasskeyController } from './auth/passkey/passkey.controller';

import { PasskeyService } from './auth/passkey/passkey.service';

import type { SsoOidcConfigurationRecord } from '@attraccess/application-models';

import { SSOLinkTokenService } from './auth/sso/link-token.service';

import { AccountLinkingExceptionFilter } from './auth/sso/oidc/account-linking.exception-filter';

import { OidcCookieStateStore } from './auth/sso/oidc/oidc-cookie-state-store';

import { SSOOIDCPassportGuard } from './auth/sso/oidc/oidc-passport.guard';

import { SSOOIDCGuard } from './auth/sso/oidc/oidc.guard';

import { SSOOIDCStrategy } from './auth/sso/oidc/oidc.strategy';

import { SSOSamlPassportGuard } from './auth/sso/saml/saml-passport.guard';

import { SSOSamlGuard } from './auth/sso/saml/saml.guard';
import { SamlLoginCookie } from './auth/sso/saml/saml-login-cookie';

import { SSOSamlStrategy } from './auth/sso/saml/saml.strategy';

import { SSOController } from './auth/sso/sso.controller';
import { SsoProviderDeletionController } from './auth/sso/sso-provider-deletion.controller';
import { SSO_CONTROLLER_SERVICES } from './auth/sso/sso-controller.services';

import { SSOService } from './auth/sso/sso.service';

import { TwoFactorService } from './auth/two-factor.service';
import { RecoveryCodesService } from './auth/two-factor-recovery/recovery-codes.service';
import { RecoveryNoticesService } from './auth/two-factor-recovery/recovery-notices.service';
import { AdminRecoveryService } from './auth/two-factor-recovery/admin-recovery.service';
import { AdminRecoveryController } from './auth/two-factor-recovery/admin-recovery.controller';

import { PasswordPolicyModule } from './password-policy/password-policy.module';

import { AuthAuditLogger } from './rate-limiting/auth-audit.logger';

import { AuthRateLimitInterceptor } from './rate-limiting/auth-rate-limit.interceptor';

import { BruteForceProtectionService } from './rate-limiting/brute-force.service';

import { MailRequestLimitService } from './rate-limiting/mail-request-limit.service';

import { LoginRateLimitGuard } from './rate-limiting/login.rate-limit.guard';

import type { Redis } from 'ioredis';

import { TokenHashService } from '../encryption/token-hash.service';

import { VALKEY_CLIENT } from '../valkey/valkey.module';

import { SESSION_STORE, SessionStore } from './auth/session-store/session-store';

import {
  DATABASE_SESSION_STORE,
  SessionsPersistenceModule,
} from '../database/adapters/sessions/sessions-persistence.module';
import { UsersPersistenceModule } from '../database/adapters/users/users-persistence.module';
import { AuthPersistenceModule } from '../database/adapters/auth/auth-persistence.module';
import { SettingsPersistenceModule } from '../database/adapters/settings/settings-persistence.module';
import { EmailPersistenceModule } from '../database/adapters/email/email-persistence.module';
import { SsoPersistenceModule } from '../database/adapters/sso/sso-persistence.module';
import { PasskeysPersistenceModule } from '../database/adapters/passkeys/passkeys-persistence.module';
import { RateLimitingPersistenceModule } from '../database/adapters/rate-limiting/rate-limiting-persistence.module';
import { SESSION_USER_DIRECTORY, SessionUserDirectory } from './auth/session-store/session-user-directory.port';

import { ValkeySessionStore } from './auth/session-store/valkey.session-store';
import { UserAccounts } from './users/accounts/user-accounts';
import { UserDirectory } from './users/directory/user-directory';

export const sessionStoreProvider = {
  provide: SESSION_STORE,
  inject: [{ token: VALKEY_CLIENT, optional: true }, DATABASE_SESSION_STORE, SESSION_USER_DIRECTORY, TokenHashService],
  useFactory: (
    valkeyClient: Redis | null,
    databaseStore: SessionStore,
    users: SessionUserDirectory,
    tokenHashService: TokenHashService,
  ): SessionStore => {
    if (valkeyClient) {
      return new ValkeySessionStore(valkeyClient, users, tokenHashService);
    }
    return databaseStore;
  },
};

@Module({
  imports: [
    UsersPersistenceModule,
    AuthPersistenceModule,
    SettingsPersistenceModule,
    SessionsPersistenceModule,
    SsoPersistenceModule,
    PasskeysPersistenceModule,
    RateLimitingPersistenceModule,
    EmailPersistenceModule,
    PassportModule,
    EmailModule,
    EncryptionModule,
    LicenseModule,
    SettingsModule,
    PasswordPolicyModule,
    NotificationsModule,
    RbacModule,
  ],
  providers: [
    sessionStoreProvider,
    UsersService,
    UserAccounts,
    UserDirectory,
    SignupDomainService,
    UserRegistrationService,
    UnverifiedEmailChangeService,
    UserPasswordService,
    UserInvitationService,
    UserPermissionsService,
    UserAdministrationService,
    SsoProviderUsersService,
    SsoDisconnectService,
    OwnAccountService,
    CurrentPasswordCheckService,
    SelfIdentityCheckService,
    PasskeyConfirmationService,
    AuthService,
    SessionService,
    TwoFactorService,
    RecoveryCodesService,
    RecoveryNoticesService,
    AdminRecoveryService,
    PasskeyService,
    ApiTokenService,
    ApiTokenRequestRateLimitService,
    {
      provide: APP_INTERCEPTOR,
      useClass: ApiTokenRequestRateLimitInterceptor,
    },
    LocalStrategy,
    SessionStrategy,
    SSOService,
    ...SSO_CONTROLLER_SERVICES,
    SsoLogoutService,
    OidcTokenVerifier,
    OidcSessionResyncer,
    // Add further protocols' resyncers (e.g. SAML) to the factory to enable their session-time re-sync.
    {
      provide: SESSION_PERMISSION_RESYNCERS,
      useFactory: (oidc: OidcSessionResyncer) => [oidc],
      inject: [OidcSessionResyncer],
    },
    SsoSessionPermissionSyncService,
    { provide: SessionPermissionSync, useExisting: SsoSessionPermissionSyncService },
    CookieConfigService,
    OidcCookieStateStore,
    SSOOIDCGuard,
    SSOOIDCPassportGuard,
    SSOSamlGuard,
    SamlLoginCookie,
    SSOSamlPassportGuard,
    SSOSamlStrategy,
    SSOLinkTokenService,
    SsoAccountResolver,
    SsoEmailLinker,
    AccountLinkingExceptionFilter,
    SsoIdentityCheckExceptionFilter,
    BruteForceProtectionService,
    AuthAuditLogger,
    AuthRateLimitInterceptor,
    LoginRateLimitGuard,
    MailRequestLimitService,
    {
      provide: SSOOIDCStrategy,
      useFactory: async (moduleRef: ModuleRef, settingsService: SettingsService, stateStore: OidcCookieStateStore) => {
        // Placeholder config; actual OIDC providers are resolved at request time
        const config = {
          issuer: 'placeholder',
          authorizationURL: 'placeholder',
          tokenURL: 'placeholder',
          userInfoURL: 'placeholder',
          clientId: 'placeholder',
          clientSecret: 'placeholder',
        } as SsoOidcConfigurationRecord;

        const appUrl = await settingsService.getUrl();
        // Use fallback during first-time setup when no settings exist; real callback is only needed when OIDC is used
        const callbackURL = appUrl
          ? appUrl.replace(/\/$/, '') + '/api/sso/OIDC/callback'
          : 'http://localhost:3000/api/sso/OIDC/callback';

        return new SSOOIDCStrategy(moduleRef, config, callbackURL, stateStore);
      },
      inject: [ModuleRef, SettingsService, OidcCookieStateStore],
    },
  ],
  controllers: [
    UsersRegistrationController,
    UserInvitationsController,
    SelfIdentityCheckController,
    UserProfileController,
    UsersAdminController,
    UserSsoLinkController,
    UserPermissionsController,
    AuthController,
    TwoFactorController,
    AdminRecoveryController,
    PasskeyController,
    ApiTokenController,
    SSOController,
    SsoProviderDeletionController,
    SsoLogoutController,
    RbacController,
  ],
  exports: [UsersService, AuthService, SessionService, BruteForceProtectionService, AuthAuditLogger, RbacModule],
})
export class UsersAndAuthModule {}
