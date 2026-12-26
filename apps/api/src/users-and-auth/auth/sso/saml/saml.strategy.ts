import { resolveSamlNameClaims } from '../sso-name-claims';
import { SsoSessionRequest } from '../sso-session-request';
import type { AuthenticatedSessionUser, SsoSamlConfigurationRecord } from '@attraccess/application-models';
import { SSOProviderType } from '@attraccess/application-models';
import { DEFAULT_SAML_ROLE_ATTRIBUTE_KEYS } from '@attraccess/shared';

import { BadRequestException, Injectable, Logger, UnauthorizedException } from '@nestjs/common';

import { ModuleRef } from '@nestjs/core';

import { PassportSamlConfig, Profile as SamlProfile, Strategy, MultiSamlStrategy } from '@node-saml/passport-saml';
import { ValidateInResponseTo } from '@node-saml/node-saml';

import { MetricsService } from '../../../../metrics/metrics.service';

import { SsoAccountResolver } from '../account-resolution/sso-account-resolver.service';

import { AccountLinkingRequiredException } from '../oidc/exceptions/account-linking-required.exception';

import { classifySsoFailureReason, markSsoFailureMetricRecorded, recordSsoLoginFailure } from '../sso-metrics';

import { SAML_LOGIN_LIFETIME_MS, SSOSamlRequest, SSOSamlRequestOptions } from './saml.types';

import { SamlRequestIdCache } from './saml-request-id-cache';

import { SamlResponseCheck } from './saml-response-check';

import { SESSION_STORE, SessionStore } from '../../session-store/session-store';

import { buildSamlSessionContext } from './saml-session-context';

import { RbacService } from '../../../rbac/rbac.service';

import { resolveSsoRoleAssignments } from '../permission-mapping';

import { SSOService } from '../sso.service';

import { EncryptionService } from '../../../../encryption/encryption.service';

import { PassportStrategy } from '@nestjs/passport';

import { pendingSsoIdentityCheck } from '../../identity-check/sso-identity-check-request';
import { signsSamlRequests } from './signs-saml-requests';

export type StrategyCtor = new (...args: unknown[]) => Strategy;

type ParsedSamlAttribute = { $?: { Name?: string }; AttributeValue?: Array<{ _?: string }> };

/** The part of node-saml's parsed assertion that holds the sent attributes. */
type ParsedSamlAssertion = {
  Assertion?: { AttributeStatement?: Array<{ Attribute?: ParsedSamlAttribute[] }> };
};

export type SamlOptionsCallback = (error: Error | null, samlOptions?: PassportSamlConfig) => void;

@Injectable()
export class SSOSamlStrategy extends PassportStrategy(MultiSamlStrategy as unknown as StrategyCtor, 'sso-saml') {
  constructor(protected readonly moduleRef: ModuleRef) {
    const bootstrapLogger = new Logger(SSOSamlStrategy.name);
    const getSamlOptions = (req: SSOSamlRequest, done: SamlOptionsCallback) => {
      const requestOptions = req?.ssoSamlOptions;
      if (!requestOptions?.samlConfiguration) {
        bootstrapLogger.warn('Missing SAML request options; ensure SSOSamlGuard runs before AuthGuard.');
        return done(new BadRequestException('Missing SAML configuration') as unknown as Error);
      }

      try {
        const samlOptions = SSOSamlStrategy.buildPassportConfig(moduleRef, requestOptions, bootstrapLogger);
        // From here until validate() runs, node-saml checks the posted response (see saml-response-check.ts).
        SamlResponseCheck.validating(req);
        return done(null, samlOptions);
      } catch (error) {
        // Thrown synchronously: the options or the node-saml instance could not be built, so no response was checked.
        SamlResponseCheck.reset(req);
        const reason = error instanceof Error ? error.message : 'Unknown error';
        bootstrapLogger.error(`Failed to build SAML options: ${reason}`);
        return done(error instanceof Error ? error : new Error(reason));
      }
    };

    super({
      passReqToCallback: true,
      getSamlOptions,
    } as unknown as PassportSamlConfig);
  }

  protected readonly logger = new Logger(SSOSamlStrategy.name);

  protected recordFailure(error: unknown): void {
    try {
      const metricsService = this.moduleRef.get(MetricsService, { strict: false });
      recordSsoLoginFailure(metricsService, SSOProviderType.SAML, classifySsoFailureReason(error), this.logger);
      markSsoFailureMetricRecorded(error);
    } catch (metricsError) {
      this.logger.warn(
        `Failed to resolve MetricsService for SSO login failure metric: ${metricsError instanceof Error ? metricsError.message : String(metricsError)}`,
      );
    }
  }

  /** Logs the cause, records the failure metric and rejects the login with the given error. */
  protected rejectLogin(logMessage: string, error: Error, level: 'error' | 'warn' = 'error'): never {
    this.logger[level](logMessage);
    this.recordFailure(error);
    throw error;
  }

  async validate(req: SSOSamlRequest, profile: SamlProfile): Promise<AuthenticatedSessionUser> {
    SamlResponseCheck.validated(req);
    const requestOptions = req?.ssoSamlOptions;
    if (!requestOptions?.samlConfiguration)
      this.rejectLogin('SAML configuration missing on request', new BadRequestException('Missing SAML configuration'));

    // node-saml already matched InResponseTo against this browser's request; checked again before any account work.
    const requestId = requestOptions.loginState?.requestId;
    if (!requestId || profile?.inResponseTo !== requestId)
      this.rejectLogin(
        'SAML assertion does not answer the sign-in this browser started',
        new UnauthorizedException('SAML assertion does not answer the sign-in this browser started'),
        'warn',
      );

    const config = requestOptions.samlConfiguration;
    const providerId = requestOptions.providerId ?? config.ssoProviderId;
    const samlUserId = typeof profile?.nameID === 'string' ? profile.nameID : undefined;
    if (!samlUserId)
      this.rejectLogin(
        'No NameID found in SAML assertion',
        new BadRequestException('No NameID found in SAML assertion'),
      );

    const identityCheck = pendingSsoIdentityCheck(req);
    if (identityCheck) {
      // Only reports who answered. No account is resolved, created, linked or synchronized.
      identityCheck.identity = { providerType: SSOProviderType.SAML, providerId, subject: samlUserId };
      return { id: identityCheck.userId } as AuthenticatedSessionUser;
    }

    (req as SsoSessionRequest).ssoSessionContext = buildSamlSessionContext(profile, providerId, samlUserId);

    const email = this.resolveEmail(profile, config);

    if (!email)
      this.rejectLogin(
        'No email attribute could be resolved from the SAML assertion',
        new BadRequestException('No email found in SAML assertion'),
      );

    const resolver = this.moduleRef.get(SsoAccountResolver, { strict: false });
    const { user, created } = await resolver
      .resolveSsoUser({
        providerType: SSOProviderType.SAML,
        providerId,
        subject: samlUserId,
        email,
        emailVerified: undefined,
        usernameClaim: this.resolveDisplayName(profile, email),
        ...resolveSamlNameClaims(profile, config),
      })
      .catch((error: unknown) => {
        if (error instanceof AccountLinkingRequiredException) throw error;
        if (!(error instanceof UnauthorizedException)) {
          this.logger.error(
            'Failed to resolve user after SAML authentication',
            error instanceof Error ? error.stack : undefined,
          );
          error = new UnauthorizedException();
        }
        this.recordFailure(error);
        throw error;
      });

    if (created) await this.recordProvisioningAudit(user.id, config.ssoProviderId, 'user_created');
    return await this.syncPermissionsFromClaims(user, profile, config);
  }

  /** The attribute names roles are read from, in lower case. Configured keys replace the defaults entirely. */
  protected roleAttributeKeys(config: Pick<SsoSamlConfigurationRecord, 'roleAttributeKeys'>): readonly string[] {
    const configuredKeys = config.roleAttributeKeys?.map((key) => key.toLowerCase());
    return configuredKeys?.length ? configuredKeys : DEFAULT_SAML_ROLE_ATTRIBUTE_KEYS;
  }

  /**
   * The role attributes of the verified assertion. node-saml's profile leaves out an attribute without any value
   * element, and does not keep every value when the same attribute name is sent more than once.
   */
  protected sentRoleAttributes(profile: SamlProfile, candidateKeys: readonly string[]): ParsedSamlAttribute[] {
    const { getAssertion } = profile as { getAssertion?: () => ParsedSamlAssertion };
    return (getAssertion?.().Assertion?.AttributeStatement ?? [])
      .flatMap((statement) => statement.Attribute ?? [])
      .filter(({ $ }) => $?.Name !== undefined && candidateKeys.includes($.Name.toLowerCase()));
  }

  /** Whether the assertion carries a role attribute at all, with or without a value. */
  protected hasRoleAttribute(
    profile: SamlProfile,
    config: Pick<SsoSamlConfigurationRecord, 'roleAttributeKeys'>,
  ): boolean {
    const candidateKeys = this.roleAttributeKeys(config);
    const { attributes } = profile as { attributes?: Record<string, unknown> };
    return (
      Object.keys(attributes ?? {}).some((name) => candidateKeys.includes(name.toLowerCase())) ||
      this.sentRoleAttributes(profile, candidateKeys).length > 0
    );
  }

  protected getPermissionClaimValues(
    profile: SamlProfile,
    config: Pick<SsoSamlConfigurationRecord, 'roleAttributeKeys'>,
  ): unknown[] {
    const values: unknown[] = [];
    const profileRecord = profile as Record<string, unknown>;
    const candidateKeys = this.roleAttributeKeys(config);

    // Check candidateKeys inside the SAML attributes bag (not all attributes — that would
    // include email/displayName and make the empty-claims guard always true)
    const attributes = profileRecord.attributes;
    if (attributes && typeof attributes === 'object') {
      for (const [attrKey, attrVal] of Object.entries(attributes as Record<string, unknown>)) {
        if (candidateKeys.includes(attrKey.toLowerCase()) && attrVal !== undefined && attrVal !== null) {
          values.push(attrVal);
        }
      }
    }

    // Also check candidateKeys at the top level of the profile
    for (const [profileKey, profileVal] of Object.entries(profileRecord)) {
      if (candidateKeys.includes(profileKey.toLowerCase()) && profileVal !== undefined && profileVal !== null) {
        values.push(profileVal);
      }
    }

    for (const { AttributeValue } of this.sentRoleAttributes(profile, candidateKeys)) {
      for (const value of AttributeValue ?? []) {
        // A value with child elements is no plain role name; the profile does not offer it as text either.
        const isText = Object.keys(value).every((key) => key === '_' || key === '$');
        if (isText && value._ !== undefined) values.push(value._);
      }
    }

    return values;
  }

  protected resolveRoleNamesFromClaims(claimValues: unknown[]): string[] {
    const roleNames: string[] = [];
    for (const value of claimValues) {
      if (Array.isArray(value)) {
        for (const entry of value) {
          if (typeof entry === 'string') roleNames.push(entry);
        }
      } else if (typeof value === 'string') {
        roleNames.push(value);
      }
    }
    return roleNames;
  }

  protected async syncPermissionsFromClaims(
    user: AuthenticatedSessionUser,
    profile: SamlProfile,
    config: SsoSamlConfigurationRecord,
  ): Promise<AuthenticatedSessionUser> {
    const claimValues = this.getPermissionClaimValues(profile, config);
    const roleNames = this.resolveRoleNamesFromClaims(claimValues);
    const roleAssignments = resolveSsoRoleAssignments(roleNames, config.roleMappings);
    this.logger.debug(`RBAC role keys from SAML: ${JSON.stringify(roleAssignments.map((r) => r.roleKey))}`);

    const rbacService = this.moduleRef.get(RbacService, { strict: false });
    if (!rbacService) {
      this.logger.warn('RbacService not available via ModuleRef — SSO role sync skipped; existing roles preserved');
    }
    // Only sync when the assertion contained at least one role/group attribute key. A
    // present-but-empty attribute is authoritative and revokes this provider's SSO-managed roles;
    // a wholly absent attribute (IdP misconfiguration, transient omission) must not silently
    // revoke anything. Intentionally not gated on a configured mapping: a cleared mapping must
    // still sync (with zero assignments) so roles granted under the old mapping get revoked.
    let changes: { added: string[]; removed: string[]; updated: string[] } | undefined;
    if (rbacService && (claimValues.length > 0 || this.hasRoleAttribute(profile, config))) {
      changes = await rbacService.syncSsoRoles(user.id, roleAssignments, SSOProviderType.SAML, config.ssoProviderId);
    }
    if (changes) await this.recordProvisioningAudit(user.id, config.ssoProviderId, 'permissions_synced', changes);
    return user;
  }

  protected async recordProvisioningAudit(
    userId: number,
    providerId: number,
    action: 'user_created' | 'permissions_synced',
    changes?: { added: string[]; removed: string[]; updated: string[] },
  ): Promise<void> {
    try {
      const ssoService = this.moduleRef.get(SSOService, { strict: false });
      await ssoService?.recordSignInProvisioning(
        SSOProviderType.SAML,
        providerId,
        userId,
        action,
        action === 'user_created' ? { userCreated: true } : changes,
      );
    } catch (error) {
      this.logger.warn(
        `Failed to record committed SAML provisioning audit: ${error instanceof Error ? error.message : String(error)}`,
      );
    }
  }

  protected static toPem(cert: string): string {
    const sanitized = cert
      .replace(/-----BEGIN CERTIFICATE-----/g, '')
      .replace(/-----END CERTIFICATE-----/g, '')
      .trim();
    const chunked = sanitized.match(/.{1,64}/g)?.join('\n') ?? sanitized;
    return `-----BEGIN CERTIFICATE-----\n${chunked}\n-----END CERTIFICATE-----`;
  }

  protected static decryptSigningKey(
    moduleRef: ModuleRef,
    encrypted?: string | null,
    logger?: Logger,
  ): string | undefined {
    if (!encrypted) {
      return undefined;
    }

    try {
      const encryptionService = moduleRef.get(EncryptionService, { strict: false });
      if (!encryptionService) {
        logger?.error('EncryptionService is not available; cannot decrypt SAML signing key');
        return undefined;
      }
      return encryptionService.decrypt(encrypted);
    } catch (error) {
      const reason = error instanceof Error ? error.message : 'Unknown error';
      logger?.error(`Failed to decrypt SAML signing key: ${reason}`);
      return undefined;
    }
  }

  /** Provider settings shared by sign-in and Single Logout. The key is always included: logout messages are signed. */
  static buildProviderConfig(
    moduleRef: ModuleRef,
    requestOptions: Omit<SSOSamlRequestOptions, 'phase' | 'loginState'>,
    logger: Logger,
  ): PassportSamlConfig {
    const config = requestOptions.samlConfiguration;
    const signingPrivateKey = SSOSamlStrategy.decryptSigningKey(moduleRef, config.spSigningKeyEncrypted, logger);
    const signingCertificatePem = config.spSigningCertificate
      ? SSOSamlStrategy.toPem(config.spSigningCertificate)
      : undefined;

    if (signsSamlRequests(config) && (!signingPrivateKey || !signingCertificatePem)) {
      logger.warn(
        'SAML request signing is enabled but signing materials are missing. AuthnRequests will be sent unsigned.',
      );
    }

    return {
      entryPoint: config.entryPoint,
      issuer: config.issuer,
      idpIssuer: config.idpIssuer || undefined,
      callbackUrl: requestOptions.callbackUrl,
      idpCert: SSOSamlStrategy.toPem(config.certificate),
      // node-saml checks against the issuer when no audience is given.
      audience: config.audience?.trim() ? config.audience : undefined,
      wantAssertionsSigned: config.wantAssertionsSigned,
      wantAuthnResponseSigned: config.wantAuthnResponseSigned,
      forceAuthn: config.forceAuthn,
      identifierFormat: null,
      disableRequestedAuthnContext: false,
      privateKey: signingPrivateKey,
    };
  }

  /**
   * Sign-in settings: an assertion is accepted only as the answer to the AuthnRequest this browser started (its
   * sign-in cookie names the ID), and only once. The request IDs and received assertions live in the shared session
   * store, so this holds across API instances. IdP-initiated (unsolicited) responses are refused.
   */
  static buildPassportConfig(
    moduleRef: ModuleRef,
    requestOptions: SSOSamlRequestOptions,
    logger: Logger,
  ): PassportSamlConfig {
    const store = moduleRef.get<string, SessionStore>(SESSION_STORE, { strict: false });
    if (!store) throw new Error('The session store is not available; SAML sign-in cannot be checked');
    const providerId = requestOptions.providerId ?? requestOptions.samlConfiguration.ssoProviderId;
    const requestId = requestOptions.loginState?.requestId;
    const shared = SSOSamlStrategy.buildProviderConfig(moduleRef, requestOptions, logger);

    return {
      ...shared,
      // node-saml signs every request it has a key for.
      privateKey: signsSamlRequests(requestOptions.samlConfiguration) ? shared.privateKey : undefined,
      // An identity check asks the provider to have the user log in again.
      ...(requestOptions.loginState?.identityCheck ? { forceAuthn: true } : {}),
      validateInResponseTo: ValidateInResponseTo.always,
      rejectReplayedAssertions: true,
      requestIdExpirationPeriodMs: SAML_LOGIN_LIFETIME_MS,
      cacheProvider: new SamlRequestIdCache(store, providerId, requestId),
      ...(requestId ? { generateUniqueId: () => requestId } : {}),
    };
  }

  protected resolveEmail(profile: SamlProfile, config: SsoSamlConfigurationRecord): string | undefined {
    const baseCandidates = [
      'email',
      'mail',
      'Email',
      'http://schemas.xmlsoap.org/ws/2005/05/identity/claims/emailaddress',
      'urn:oid:1.2.840.113549.1.9.1',
    ];
    const customCandidates = Array.isArray(config.emailAttributeKeys)
      ? config.emailAttributeKeys.filter(
          (candidate): candidate is string => typeof candidate === 'string' && candidate.trim().length > 0,
        )
      : [];
    const candidates = [...customCandidates, ...baseCandidates];
    for (const key of candidates) {
      const raw = (profile as Record<string, unknown>)[key];
      if (typeof raw === 'string' && raw.trim().length > 0) {
        return raw;
      }
      if (Array.isArray(raw) && raw.length > 0 && typeof raw[0] === 'string') {
        return raw[0];
      }
    }
    if (Array.isArray((profile as unknown as { emails?: string[] }).emails)) {
      const [first] = (profile as unknown as { emails?: string[] }).emails ?? [];
      if (first) return first;
    }

    const attributes = (profile as Record<string, unknown>).attributes as Record<string, unknown> | undefined;
    if (attributes) {
      for (const key of candidates) {
        const attributeValue = attributes[key];
        if (typeof attributeValue === 'string' && attributeValue.trim().length > 0) {
          return attributeValue;
        }
        if (Array.isArray(attributeValue) && attributeValue.length > 0 && typeof attributeValue[0] === 'string') {
          return attributeValue[0];
        }
      }
    }

    this.logger.debug('No email attribute could be resolved from the SAML assertion');
    return undefined;
  }

  protected resolveDisplayName(profile: SamlProfile, fallbackEmail: string): string {
    const candidates = ['displayName', 'cn', 'http://schemas.xmlsoap.org/ws/2005/05/identity/claims/name', 'name'];
    for (const key of candidates) {
      const value = (profile as Record<string, unknown>)[key];
      if (typeof value === 'string' && value.trim().length > 0) {
        return value;
      }
    }
    return fallbackEmail;
  }
}
