import { registerSsoControllerFixture } from './sso.controller.sso-controller.test-fixture';
import * as discovery from './providers/discovery-client';
import type { SsoProviderRecord } from '@attraccess/application-models';
import { toPublicSsoProvider, toSsoProviderResponse } from './dto/sso-provider-response.dto';
import { AuthenticationType, SSOProviderType } from '@attraccess/application-models';
import { CreateSSOProviderDto } from './dto/create-sso-provider.dto';
import { AuthenticatedRequest } from '@attraccess/plugins-backend-sdk';
import { Logger, BadRequestException, UnauthorizedException, ForbiddenException } from '@nestjs/common';
import { EXCEPTION_FILTERS_METADATA } from '@nestjs/common/constants';
import { SsoIdentityCheckExceptionFilter } from '../identity-check/sso-identity-check.exception-filter';
import { SSOController } from './sso.controller';
import { LicenseError, LicenseService } from '../../../license/license.service';
import { markSsoIdentityCheck } from '../identity-check/sso-identity-check-request';
import { AuthService } from './../auth.service';
import { UsersService } from './../../users/users.service';
import { SessionService } from './../session.service';
import type { Response, Request } from 'express';
import { SSO_OIDC_REDIRECT_FROM_STATE_REQUEST_KEY } from './oidc/oidc-cookie-state-store';
import { ssoProviderAuditEvent } from './audit/provider-audit';
import { RbacService } from './../../rbac/rbac.service';
import { UpdateSSOProviderDto } from './dto/update-sso-provider.dto';

describe('SsoController', () => {
  const fixture = registerSsoControllerFixture();

  it.each(['oidcLoginCallback', 'samlLoginCallback'] as const)(
    '%s brings a failed identity check back to the account page',
    (route) => {
      const filters = Reflect.getMetadata(EXCEPTION_FILTERS_METADATA, SSOController.prototype[route]);
      expect(filters).toContain(SsoIdentityCheckExceptionFilter);
    },
  );

  describe('getProviders', () => {
    it('should return an array of providers', async () => {
      const result = await fixture.controller.getAll();
      expect(result).toEqual([toPublicSsoProvider(fixture.mockSSOProvider)]);
      expect(fixture.ssoService.getAllProviders).toHaveBeenCalled();
    });

    it('offers no provider while the SSO module is missing', async () => {
      const license = fixture.module.get(LicenseService);
      jest.spyOn(license, 'verifyLicense').mockRejectedValueOnce(new LicenseError('the sso module is switched off'));

      await expect(fixture.controller.getAll()).resolves.toEqual([]);
    });

    it('tells only administrators whether accounts are linked by email', async () => {
      const [listed] = await fixture.controller.getAll();
      expect(listed.oidcConfiguration).toBeDefined();
      expect(listed.oidcConfiguration).not.toHaveProperty('emailLinking');

      const detail = await fixture.controller.getOneById('1');
      expect(detail.oidcConfiguration).toMatchObject({ emailLinking: 'off' });
    });
  });

  describe('provider responses', () => {
    it('never carry the client secret, the provisioning secret or the encrypted signing key', async () => {
      const samlProvider = {
        ...fixture.mockSSOProvider,
        oidcConfiguration: fixture.mockSSOProvider.oidcConfiguration,
        samlConfiguration: {
          id: 5,
          ssoProviderId: 1,
          entryPoint: 'https://idp/sso',
          issuer: 'sp',
          certificate: 'CERT',
          signRequest: false,
          wantAssertionsSigned: false,
          wantAuthnResponseSigned: true,
          forceAuthn: false,
          provisioningSecret: 'provisioning-secret',
          spSigningKeyEncrypted: 'encrypted-signing-key',
          spSigningKeyEncryptionKeyId: 'default',
          createdAt: new Date(),
          updatedAt: new Date(),
        },
      } as SsoProviderRecord;
      jest.spyOn(fixture.ssoService, 'getAllProviders').mockResolvedValueOnce([samlProvider]);

      const [provider] = await fixture.controller.getAll();
      const json = JSON.stringify(provider);

      expect(json).not.toMatch(/test-client-secret|provisioning-secret|encrypted-signing-key/);
      expect(provider.oidcConfiguration).not.toHaveProperty('clientSecret');
      expect(provider.samlConfiguration).toMatchObject({
        entryPoint: 'https://idp/sso',
        spSigningKeyEncryptionKeyId: 'default',
      });
    });
  });

  describe('getProviderById', () => {
    it('should return a single provider', async () => {
      const result = await fixture.controller.getOneById('1');
      expect(result).toEqual(toSsoProviderResponse(fixture.mockSSOProvider));
      expect(fixture.ssoService.getProviderById).toHaveBeenCalledWith(1);
    });
  });

  const ACTOR = { id: 1, authenticationMethod: 'session' };

  describe('createProvider', () => {
    it('should create a new provider when user has permission, as the signed-in admin', async () => {
      const createDto: CreateSSOProviderDto = {
        name: 'New Provider',
        type: SSOProviderType.OIDC,
        oidcConfiguration: {
          issuer: 'https://new-issuer.com',
          authorizationURL: 'https://new-issuer.com/auth',
          tokenURL: 'https://new-issuer.com/token',
          userInfoURL: 'https://new-issuer.com/userinfo',
          clientId: 'new-client-id',
          clientSecret: 'new-client-secret',
        },
      };

      const result = await fixture.controller.createOne(createDto, { user: { id: 1 } } as AuthenticatedRequest);

      expect(result).toEqual(toSsoProviderResponse(fixture.mockSSOProvider));
      expect(fixture.ssoService.createProvider).toHaveBeenCalledWith(createDto, ACTOR);
    });
  });

  describe('updateProvider', () => {
    it('should update a provider when user has permission', async () => {
      const updateDto: UpdateSSOProviderDto = {
        name: 'Updated Provider',
      };

      // Provider without permission mappings — no ceiling check triggered.
      jest.spyOn(fixture.ssoService, 'getProviderById').mockResolvedValueOnce({
        ...fixture.mockSSOProvider,
        oidcConfiguration: { ...fixture.mockSSOProvider.oidcConfiguration, roleMappings: {} },
      } as SsoProviderRecord);

      const mockReq = {
        user: { id: 1, effectivePermissions: new Set(['users.roles.manage']) },
      } as unknown as AuthenticatedRequest;
      const result = await fixture.controller.updateOne('1', updateDto, mockReq);

      expect(result).toEqual(toSsoProviderResponse(fixture.mockSSOProvider));
      expect(fixture.ssoService.updateProvider).toHaveBeenCalledWith(1, updateDto, ACTOR);
    });

    it('gates explicit null roleMappings behind users.roles.manage', async () => {
      const updateDto = {
        oidcConfiguration: { roleMappings: null },
      } as unknown as UpdateSSOProviderDto;

      const mockReq = { user: { id: 1, effectivePermissions: new Set<string>() } } as unknown as AuthenticatedRequest;

      await expect(fixture.controller.updateOne('1', updateDto, mockReq)).rejects.toThrow(ForbiddenException);
      expect(fixture.ssoService.updateProvider).not.toHaveBeenCalled();
    });
  });

  describe('deleteProvider', () => {
    it('should delete a provider when user has permission', async () => {
      await fixture.deletionController.deleteOne(1, { user: { id: 1 } } as AuthenticatedRequest);

      expect(fixture.ssoService.deleteProvider).toHaveBeenCalledWith(1, ACTOR, expect.any(Function));
    });
  });

  // SSOService records these inside its create/update/delete transaction.
  describe('provider lifecycle audit event', () => {
    const actor = { id: 1, authenticationMethod: 'session' as const };

    it('snapshots a created and a deleted provider without its secrets', () => {
      expect(ssoProviderAuditEvent('created', actor, fixture.mockSSOProvider)).toMatchObject({
        domain: 'sso',
        action: 'sso.provider.created',
        actor,
        subject: { type: 'sso.provider', id: fixture.mockSSOProvider.id },
        details: { before: 'null', after: expect.not.stringContaining('test-client-secret') },
      });
      expect(
        ssoProviderAuditEvent('deleted', actor, fixture.mockSSOProvider, {
          roles: { handling: null, affectedUsers: 0, administratorKept: false },
          users: { handling: null, linked: 0, kept: 0, deleted: 0 },
        }),
      ).toMatchObject({
        action: 'sso.provider.deleted',
        details: expect.objectContaining({ after: 'null' }),
      });
    });

    it('suppresses a true no-op but records a safe secret rotation flag', () => {
      const provider = fixture.mockSSOProvider;
      expect(ssoProviderAuditEvent('updated', actor, provider, provider)).toBeNull();
      const rotated = {
        ...provider,
        oidcConfiguration: { ...provider.oidcConfiguration, clientSecret: 'replacement' },
      } as SsoProviderRecord;
      expect(ssoProviderAuditEvent('updated', actor, rotated, provider)).toMatchObject({
        action: 'sso.provider.updated',
        details: expect.objectContaining({ changes: JSON.stringify({ changed: [], rotated: ['clientSecret'] }) }),
      });
      expect(JSON.stringify(ssoProviderAuditEvent('updated', actor, rotated, provider))).not.toContain('replacement');
    });

    it('does not report rotation when a SAML form resubmits its unchanged certificate', () => {
      const provider = fixture.mockSamlProvider;
      const resubmitted = { ...provider, samlConfiguration: { ...provider.samlConfiguration } } as SsoProviderRecord;
      expect(ssoProviderAuditEvent('updated', actor, resubmitted, provider)).toBeNull();
    });

    it('uses the authoritative configuration to detect same-count mapping and query-only URL changes', () => {
      const before = {
        ...fixture.mockSSOProvider,
        oidcConfiguration: {
          ...fixture.mockSSOProvider.oidcConfiguration,
          authorizationURL: 'https://test-issuer.com/auth?tenant=one',
          roleMappings: { 'user-manager': ['admins'] },
        },
      } as SsoProviderRecord;
      const after = {
        ...before,
        oidcConfiguration: {
          ...before.oidcConfiguration,
          authorizationURL: 'https://test-issuer.com/auth?tenant=two',
          roleMappings: { 'billing-manager': ['billing'] },
        },
      } as SsoProviderRecord;

      expect(ssoProviderAuditEvent('updated', actor, after, before)?.details).toMatchObject({
        changes: JSON.stringify({
          changed: ['configuration.authorizationURL', 'configuration.roleMappings'],
          rotated: [],
        }),
      });
    });

    it('records certificate replacement as a rotation without retaining certificate material', () => {
      const before = fixture.mockSamlProvider;
      const after = {
        ...before,
        samlConfiguration: { ...before.samlConfiguration, certificate: 'REPLACEMENT' },
      } as SsoProviderRecord;

      const event = ssoProviderAuditEvent('updated', actor, after, before);
      expect(event?.details).toMatchObject({
        changes: JSON.stringify({ changed: [], rotated: ['identityProviderCertificate'] }),
      });
      expect(JSON.stringify(event)).not.toContain('REPLACEMENT');
    });
  });

  describe('linkUserToExternalAccount', () => {
    const linkRequest = { ip: '203.0.113.9', res: { setHeader: jest.fn() } } as unknown as Request;
    const linkPayload = {
      jti: 'jti-1',
      email: 'user@example.com',
      providerId: 1,
      providerType: SSOProviderType.OIDC,
      ssoSubject: 'sub-123',
      iat: Date.now(),
      exp: Date.now() + 600000,
    };

    const baseUser = {
      id: 42,
      authenticationDetails: [
        {
          id: 10,
          type: AuthenticationType.LOCAL_PASSWORD,
        } as Record<string, unknown>,
      ],
    };

    function setupLinkMocks({
      existingSSODetail = null as Record<string, unknown> | null,
      passwordOk = true,
      ssoSubjectExistsForOtherUser = false,
      hasLocalPassword = true,
      userExists = true,
      payload = linkPayload,
    } = {}) {
      const authService = fixture.module.get<AuthService>(AuthService);
      const usersService = fixture.module.get<UsersService>(UsersService);

      (fixture.linkTokenService.verify as jest.Mock).mockResolvedValue(payload);
      (authService.findSSOAuthenticationDetail as jest.Mock).mockResolvedValue(existingSSODetail);
      (authService.updateSSOSubject as jest.Mock).mockResolvedValue(undefined);
      (authService.validateAuthenticationDetails as jest.Mock).mockResolvedValue(passwordOk);
      (authService.findUserIdBySSO as jest.Mock).mockResolvedValue(ssoSubjectExistsForOtherUser ? 999 : null);
      (authService.addAuthenticationDetails as jest.Mock).mockResolvedValue(undefined);
      (authService.removeAuthenticationDetails as jest.Mock).mockResolvedValue(undefined);
      (usersService.updateOne as jest.Mock).mockResolvedValue(undefined);

      const user = userExists
        ? {
            ...baseUser,
            authenticationDetails: hasLocalPassword ? baseUser.authenticationDetails : [],
          }
        : null;
      (usersService.findOne as jest.Mock).mockResolvedValue(user);

      return { authService, usersService };
    }

    describe('fresh linking (no prior SSO)', () => {
      it('links when password is valid and removes local password', async () => {
        const { authService, usersService } = setupLinkMocks();

        const result = await fixture.controller.linkUserToExternalAccount(
          { linkToken: 'token', password: 'secret' },
          linkRequest,
        );

        expect(result).toEqual({ OK: true });
        expect(authService.addAuthenticationDetails).toHaveBeenCalledWith(baseUser.id, {
          type: AuthenticationType.SSO,
          details: { providerId: 1, providerType: SSOProviderType.OIDC, subject: 'sub-123' },
        });
        expect(authService.updateSSOSubject).not.toHaveBeenCalled();
        expect(authService.removeAuthenticationDetails).toHaveBeenCalledWith(10);
        expect(usersService.updateOne).toHaveBeenCalledWith(baseUser.id, { externalIdentifier: null });
      });

      it('verifies link token', async () => {
        setupLinkMocks();

        await fixture.controller.linkUserToExternalAccount({ linkToken: 'my-token', password: 'secret' }, linkRequest);

        expect(fixture.linkTokenService.verify).toHaveBeenCalledWith('my-token');
      });

      it('looks up user by email from link payload', async () => {
        const { usersService } = setupLinkMocks();

        await fixture.controller.linkUserToExternalAccount({ linkToken: 'token', password: 'secret' }, linkRequest);

        expect(usersService.findOne).toHaveBeenCalledWith({ email: 'user@example.com' }, ['authenticationDetails']);
      });
    });

    describe('re-linking (same provider, changed subject)', () => {
      const existingSSODetailSameProvider: Record<string, unknown> = {
        id: 20,
        userId: 42,
        type: AuthenticationType.SSO,
        providerType: SSOProviderType.OIDC,
        providerId: 1,
        ssoSubject: 'old-sub-from-test-idp',
      } as Record<string, unknown>;

      it('updates ssoSubject when re-linking to the same provider', async () => {
        const { authService } = setupLinkMocks({ existingSSODetail: existingSSODetailSameProvider });

        const result = await fixture.controller.linkUserToExternalAccount(
          { linkToken: 'token', password: 'secret' },
          linkRequest,
        );

        expect(result).toEqual({ OK: true });
        expect(authService.updateSSOSubject).toHaveBeenCalledWith(20, 'sub-123');
        expect(authService.addAuthenticationDetails).not.toHaveBeenCalled();
      });

      it('still validates password before updating subject', async () => {
        const { authService } = setupLinkMocks({
          existingSSODetail: existingSSODetailSameProvider,
          passwordOk: false,
        });

        await expect(
          fixture.controller.linkUserToExternalAccount({ linkToken: 'token', password: 'wrong' }, linkRequest),
        ).rejects.toThrow(UnauthorizedException);

        expect(authService.updateSSOSubject).not.toHaveBeenCalled();
      });

      it('removes local password after re-linking', async () => {
        const { authService } = setupLinkMocks({ existingSSODetail: existingSSODetailSameProvider });

        await fixture.controller.linkUserToExternalAccount({ linkToken: 'token', password: 'secret' }, linkRequest);

        expect(authService.removeAuthenticationDetails).toHaveBeenCalledWith(10);
      });

      it('clears externalIdentifier after re-linking', async () => {
        const { usersService } = setupLinkMocks({ existingSSODetail: existingSSODetailSameProvider });

        await fixture.controller.linkUserToExternalAccount({ linkToken: 'token', password: 'secret' }, linkRequest);

        expect(usersService.updateOne).toHaveBeenCalledWith(42, { externalIdentifier: null });
      });

      it('rejects re-linking if new subject is already bound to another user', async () => {
        const { authService } = setupLinkMocks({
          existingSSODetail: existingSSODetailSameProvider,
          ssoSubjectExistsForOtherUser: true,
        });

        await expect(
          fixture.controller.linkUserToExternalAccount({ linkToken: 'token', password: 'secret' }, linkRequest),
        ).rejects.toThrow(BadRequestException);

        expect(authService.updateSSOSubject).not.toHaveBeenCalled();
      });
    });

    describe('cross-provider rejection', () => {
      const existingSSODetailDifferentProvider: Record<string, unknown> = {
        id: 30,
        userId: 42,
        type: AuthenticationType.SSO,
        providerType: SSOProviderType.SAML,
        providerId: 2,
        ssoSubject: 'saml-sub-456',
      } as Record<string, unknown>;

      it('rejects linking when user is already linked to a different provider', async () => {
        const { authService } = setupLinkMocks({ existingSSODetail: existingSSODetailDifferentProvider });

        await expect(
          fixture.controller.linkUserToExternalAccount({ linkToken: 'token', password: 'secret' }, linkRequest),
        ).rejects.toThrow(BadRequestException);

        expect(authService.addAuthenticationDetails).not.toHaveBeenCalled();
        expect(authService.updateSSOSubject).not.toHaveBeenCalled();
      });

      it('throws SSO_ALREADY_LINKED error message for cross-provider linking', async () => {
        setupLinkMocks({ existingSSODetail: existingSSODetailDifferentProvider });

        await expect(
          fixture.controller.linkUserToExternalAccount({ linkToken: 'token', password: 'secret' }, linkRequest),
        ).rejects.toThrow('SSO_ALREADY_LINKED');
      });

      it('does not validate password when rejecting cross-provider link', async () => {
        const { authService } = setupLinkMocks({ existingSSODetail: existingSSODetailDifferentProvider });

        await expect(
          fixture.controller.linkUserToExternalAccount({ linkToken: 'token', password: 'secret' }, linkRequest),
        ).rejects.toThrow(BadRequestException);

        expect(authService.validateAuthenticationDetails).not.toHaveBeenCalled();
      });
    });

    describe('error conditions', () => {
      it('throws UnauthorizedException when user not found by email', async () => {
        setupLinkMocks({ userExists: false });

        await expect(
          fixture.controller.linkUserToExternalAccount({ linkToken: 'token', password: 'secret' }, linkRequest),
        ).rejects.toThrow(UnauthorizedException);
      });

      it('rejects when no local password is present', async () => {
        setupLinkMocks({ hasLocalPassword: false });

        await expect(
          fixture.controller.linkUserToExternalAccount({ linkToken: 'token', password: 'secret' }, linkRequest),
        ).rejects.toThrow(BadRequestException);
      });

      it('throws PASSWORD_REQUIRED when no local password exists', async () => {
        setupLinkMocks({ hasLocalPassword: false });

        await expect(
          fixture.controller.linkUserToExternalAccount({ linkToken: 'token', password: 'secret' }, linkRequest),
        ).rejects.toThrow('PASSWORD_REQUIRED');
      });

      it('rejects when password verification fails', async () => {
        setupLinkMocks({ passwordOk: false });

        await expect(
          fixture.controller.linkUserToExternalAccount({ linkToken: 'token', password: 'secret' }, linkRequest),
        ).rejects.toThrow(UnauthorizedException);
      });

      it('rejects when SSO subject is already linked to another user', async () => {
        setupLinkMocks({ ssoSubjectExistsForOtherUser: true });

        await expect(
          fixture.controller.linkUserToExternalAccount({ linkToken: 'token', password: 'secret' }, linkRequest),
        ).rejects.toThrow(BadRequestException);
      });

      it('throws SSO_SUBJECT_ALREADY_LINKED for subject collision', async () => {
        setupLinkMocks({ ssoSubjectExistsForOtherUser: true });

        await expect(
          fixture.controller.linkUserToExternalAccount({ linkToken: 'token', password: 'secret' }, linkRequest),
        ).rejects.toThrow('SSO_SUBJECT_ALREADY_LINKED');
      });
    });
  });

  describe('oidcLoginCallback', () => {
    let mockRequest: {
      user: { id: number; username: string; email: string };
      headers: Record<string, string>;
      ip: string;
      connection: { remoteAddress: string };
    } & Record<string, unknown>;
    let mockResponse: { cookie: jest.Mock; redirect: jest.Mock };
    let sessionService: SessionService;

    beforeEach(() => {
      sessionService = fixture.module.get<SessionService>(SessionService);

      mockRequest = {
        user: { id: 1, username: 'testuser', email: 'test@example.com' },
        headers: {
          'user-agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36',
          accept: 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8',
        },
        ip: '127.0.0.1',
        connection: { remoteAddress: '127.0.0.1' },
      };

      mockResponse = {
        cookie: jest.fn(),
        redirect: jest.fn(),
      };
    });

    it('should set cookie and return user data for web browser requests', async () => {
      const result = await fixture.controller.oidcLoginCallback(
        mockRequest as unknown as AuthenticatedRequest,
        undefined,
        mockResponse as unknown as Response,
      );

      expect(sessionService.createSession).toHaveBeenCalledWith(mockRequest.user, {
        userAgent: mockRequest.headers['user-agent'],
        ipAddress: mockRequest.ip,
      });

      expect(fixture.cookieConfigService.setAuthCookie).toHaveBeenCalledWith(mockResponse, 'mock-session-token');

      expect(result).toEqual({
        user: { id: 1, username: 'testuser' },
        authToken: 'mock-session-token',
      });
    });

    it('should return session token for programmatic requests', async () => {
      // Modify request to look programmatic
      mockRequest.headers.accept = 'application/json';
      mockRequest.headers['user-agent'] = 'curl/7.68.0';

      const result = await fixture.controller.oidcLoginCallback(
        mockRequest as unknown as AuthenticatedRequest,
        undefined,
        mockResponse as unknown as Response,
      );

      expect(sessionService.createSession).toHaveBeenCalledWith(mockRequest.user, {
        userAgent: mockRequest.headers['user-agent'],
        ipAddress: mockRequest.ip,
      });

      expect(mockResponse.cookie).not.toHaveBeenCalled();

      expect(result).toEqual({
        user: { id: 1, username: 'testuser' },
        authToken: 'mock-session-token',
      });
    });

    it('records a safe successful SSO login event', async () => {
      await fixture.controller.oidcLoginCallback(
        mockRequest as unknown as AuthenticatedRequest,
        undefined,
        mockResponse as unknown as Response,
        '1',
      );

      expect(fixture.identityAudit.record).toHaveBeenCalledWith(
        expect.objectContaining({
          domain: 'identity',
          action: 'identity.sso_login',
          actor: expect.objectContaining({ id: 1 }),
          subject: expect.objectContaining({ id: 1 }),
          outcome: 'succeeded',
          details: { providerId: 1 },
          request: { ipAddress: '127.0.0.1', userAgent: mockRequest.headers['user-agent'] },
        }),
      );
    });

    it('should redirect without leaking user data in URL', async () => {
      const redirectTo = 'http://localhost:3000/dashboard';

      await fixture.controller.oidcLoginCallback(
        mockRequest as unknown as AuthenticatedRequest,
        redirectTo,
        mockResponse as unknown as Response,
      );

      expect(fixture.cookieConfigService.setAuthCookie).toHaveBeenCalledWith(mockResponse, 'mock-session-token');
      expect(mockResponse.redirect).toHaveBeenCalledWith('http://localhost:3000/dashboard');
    });

    it('should strip account-linking params from redirect URL', async () => {
      const redirectTo = 'http://localhost:3000/dashboard?accountLinking=true&email=test@x.com&ssoLinkToken=abc';

      await fixture.controller.oidcLoginCallback(
        mockRequest as unknown as AuthenticatedRequest,
        redirectTo,
        mockResponse as unknown as Response,
      );

      expect(mockResponse.redirect).toHaveBeenCalledWith('http://localhost:3000/dashboard');
    });

    it('should prefer redirectTo from OIDC state over query param (fixed callback URI)', async () => {
      const redirectFromState = 'https://app.example.com/from-state';
      (mockRequest as Record<string, unknown>)[SSO_OIDC_REDIRECT_FROM_STATE_REQUEST_KEY] = redirectFromState;

      await fixture.controller.oidcLoginCallback(
        mockRequest as unknown as AuthenticatedRequest,
        'https://app.example.com/from-query',
        mockResponse as unknown as Response,
      );

      expect(mockResponse.redirect).toHaveBeenCalledWith(expect.stringContaining(redirectFromState));
    });
  });

  it.each(['discoverAuthentik', 'discoverKeycloak'] as const)(
    'builds and validates %s discovery requests',
    async (method) => {
      const fetchMock = jest
        .spyOn(discovery, 'requestDiscoveryJson')
        .mockResolvedValue({ issuer: 'https://idp.example' });
      try {
        expect(await fixture.controller[method]('idp.example/', 'team name')).toEqual({
          issuer: 'https://idp.example',
        });
        const route = method === 'discoverAuthentik' ? 'application/o' : 'realms';
        expect(fetchMock).toHaveBeenCalledWith(
          new URL(`http://idp.example/${route}/team%20name/.well-known/openid-configuration`),
        );
        await fixture.controller[method]('https://idp.example', 'team');
        expect(fetchMock).toHaveBeenLastCalledWith(
          new URL(`https://idp.example/${route}/team/.well-known/openid-configuration`),
        );
        fetchMock.mockRejectedValue(new Error('503 Unavailable'));
        await expect(fixture.controller[method]('https://idp.example', 'team')).rejects.toThrow('503 Unavailable');
        await expect(fixture.controller[method]('', 'team')).rejects.toThrow('Missing required');
        await expect(fixture.controller[method]('idp.example', '')).rejects.toThrow('Missing required');
      } finally {
        fetchMock.mockRestore();
      }
    },
  );

  describe('sso provisioning endpoints', () => {
    it('resolves OIDC users by email only when they belong to the requested provider', async () => {
      const users = fixture.module.get<UsersService>(UsersService);
      const request = { headers: { authorization: 'Bearer test-client-secret' } } as unknown as Request;
      (users.findOne as jest.Mock).mockResolvedValue({
        id: 55,
        authenticationDetails: [{ type: AuthenticationType.SSO, providerType: SSOProviderType.OIDC, providerId: 1 }],
      });
      expect(await fixture.controller.oidcLogout('1', request, { email: ' user@example.com ' })).toEqual({ OK: true });
      expect(users.findOne).toHaveBeenCalledWith({ email: 'user@example.com' }, ['authenticationDetails']);
      (users.findOne as jest.Mock).mockResolvedValue({
        id: 55,
        authenticationDetails: [{ type: AuthenticationType.SSO, providerType: SSOProviderType.OIDC, providerId: 99 }],
      });
      await expect(fixture.controller.oidcLogout('1', request, { email: 'user@example.com' })).rejects.toThrow(
        'SSO_USER_NOT_FOUND',
      );
      await expect(fixture.controller.oidcLogout('1', request, { subject: ' ', email: ' ' })).rejects.toThrow(
        'SSO_SUBJECT_OR_EMAIL_REQUIRED',
      );
    });

    it('scopes the SAML email fallback to a binding of the same provider', async () => {
      const users = fixture.module.get<UsersService>(UsersService);
      jest
        .spyOn(fixture.ssoService, 'getProviderByTypeAndIdWithConfiguration')
        .mockResolvedValue(fixture.mockSamlProvider);
      const request = { headers: { authorization: 'Bearer saml-secret' } } as unknown as Request;
      const bound = (providerId: number) => ({
        id: 55,
        externalIdentifier: 'saml-subject',
        authenticationDetails: [{ type: 'sso', providerType: SSOProviderType.SAML, providerId }],
      });
      (users.findOneBySSO as jest.Mock).mockResolvedValue(null);
      (users.findOne as jest.Mock).mockResolvedValue(bound(2));
      expect(await fixture.controller.samlLogout('2', request, { email: 'user@example.com' })).toEqual({ OK: true });
      for (const user of [
        bound(3),
        { ...bound(2), authenticationDetails: [{ type: 'sso', providerType: SSOProviderType.OIDC, providerId: 2 }] },
        { id: 55, externalIdentifier: 'saml-subject', authenticationDetails: [] },
      ]) {
        (users.findOne as jest.Mock).mockResolvedValue(user);
        await expect(fixture.controller.samlLogout('2', request, { email: 'user@example.com' })).rejects.toThrow(
          'SSO_USER_NOT_FOUND',
        );
      }
    });

    it.each(['logout', 'delete', 'permissions'] as const)(
      'does not resolve a SAML %s subject through externalIdentifier or another provider',
      async (action) => {
        const users = fixture.module.get<UsersService>(UsersService);
        jest
          .spyOn(fixture.ssoService, 'getProviderByTypeAndIdWithConfiguration')
          .mockResolvedValue(fixture.mockSamlProvider);
        const request = { headers: { authorization: 'Bearer saml-secret' } } as unknown as Request;
        // Only a user whose externalIdentifier matches exists; nothing is bound to (SAML, 2, subject).
        (users.findOneBySSO as jest.Mock).mockResolvedValue(null);
        (users.findOne as jest.Mock).mockResolvedValue({ id: 55, externalIdentifier: 'saml-subject' });
        const call =
          action === 'logout'
            ? fixture.controller.samlLogout('2', request, { subject: 'saml-subject' })
            : action === 'delete'
              ? fixture.controller.samlDeleteUser('2', request, { subject: 'saml-subject' })
              : fixture.controller.samlUpdatePermissions('2', request, { subject: 'saml-subject', roles: [] });
        await expect(call).rejects.toThrow('SSO_USER_NOT_FOUND');
        expect(users.findOneBySSO).toHaveBeenCalledWith(SSOProviderType.SAML, 2, 'saml-subject');
        expect(users.findOne).not.toHaveBeenCalledWith({ externalIdentifier: 'saml-subject' });
        expect(users.deleteOne).not.toHaveBeenCalled();
      },
    );

    it('revokes sessions for oidc logout requests', async () => {
      const usersService = fixture.module.get<UsersService>(UsersService);
      const sessionService = fixture.module.get<SessionService>(SessionService);

      (usersService.findOneBySSO as jest.Mock).mockResolvedValue({ id: 55 });

      const mockRequest = {
        headers: { authorization: 'Bearer test-client-secret' },
      } as unknown as AuthenticatedRequest;

      const result = await fixture.controller.oidcLogout('1', mockRequest as unknown as Request, { subject: 'sub-1' });

      expect(result).toEqual({ OK: true });
      expect(sessionService.revokeAllUserSessions).toHaveBeenCalledWith(55);
      expect(fixture.ssoAudit.record).toHaveBeenCalledWith(
        expect.objectContaining({
          domain: 'sso',
          action: 'sso.provisioning.sessions_revoked',
          actor: expect.objectContaining({ id: null }),
          subject: { type: 'user', id: 55 },
        }),
      );
    });

    it('deletes users for oidc delete requests', async () => {
      const usersService = fixture.module.get<UsersService>(UsersService);

      (usersService.findOneBySSO as jest.Mock).mockResolvedValue({ id: 77 });

      const mockRequest = {
        headers: { authorization: 'Bearer test-client-secret' },
      } as unknown as AuthenticatedRequest;

      const result = await fixture.controller.oidcDeleteUser('1', mockRequest as unknown as Request, {
        subject: 'sub-2',
      });

      expect(result).toEqual({ OK: true });
      expect(usersService.deleteOne).toHaveBeenCalledWith(77);
      expect(fixture.module.get(SessionService).removeSessionsOfDeletedUser).toHaveBeenCalledWith(77);
      expect(fixture.ssoAudit.record).toHaveBeenCalledWith(
        expect.objectContaining({
          domain: 'sso',
          action: 'sso.provisioning.user_deleted',
          actor: expect.objectContaining({ id: null }),
          subject: { type: 'user', id: 77 },
        }),
      );
    });

    it('does not sync RBAC roles when roles field is absent (incremental provisioning)', async () => {
      const usersService = fixture.module.get<UsersService>(UsersService);
      const rbacService = fixture.module.get<RbacService>(RbacService);

      (usersService.findOneBySSO as jest.Mock).mockResolvedValue({ id: 88 });

      const mockRequest = {
        headers: { authorization: 'Bearer test-client-secret' },
      } as unknown as AuthenticatedRequest;

      const result = await fixture.controller.oidcUpdatePermissions('1', mockRequest as unknown as Request, {
        subject: 'sub-3',
      });

      expect(result).toEqual({ OK: true });
      expect(rbacService.syncSsoRoles).not.toHaveBeenCalled();
    });

    it('maps role names using provider permission mappings', async () => {
      const usersService = fixture.module.get<UsersService>(UsersService);
      const rbacService = fixture.module.get<RbacService>(RbacService);

      (usersService.findOneBySSO as jest.Mock).mockResolvedValue({ id: 99 });

      const mockRequest = {
        headers: { authorization: 'Bearer test-client-secret' },
      } as unknown as AuthenticatedRequest;

      const result = await fixture.controller.oidcUpdatePermissions('1', mockRequest as unknown as Request, {
        subject: 'sub-4',
        roles: ['attraccess_admin'],
      });

      expect(result).toEqual({ OK: true });
      // 'attraccess_admin' → 'user-manager' via provider's roleMappings
      expect(rbacService.syncSsoRoles).toHaveBeenCalledWith(
        99,
        expect.arrayContaining([expect.objectContaining({ roleKey: 'user-manager' })]),
        SSOProviderType.OIDC,
        1,
      );
      expect(fixture.ssoAudit.record).toHaveBeenCalledWith(
        expect.objectContaining({
          domain: 'sso',
          action: 'sso.provisioning.permissions_synced',
          actor: expect.objectContaining({ id: null }),
          subject: { type: 'user', id: 99 },
          details: expect.objectContaining({
            changes: JSON.stringify({ added: ['user-manager'], removed: [], updated: [] }),
          }),
        }),
      );
    });

    it('handles SAML provisioning logout', async () => {
      const usersService = fixture.module.get<UsersService>(UsersService);
      const sessionService = fixture.module.get<SessionService>(SessionService);
      jest
        .spyOn(fixture.ssoService, 'getProviderByTypeAndIdWithConfiguration')
        .mockResolvedValueOnce(fixture.mockSamlProvider);

      (usersService.findOneBySSO as jest.Mock).mockResolvedValue({ id: 101 });

      const mockRequest = {
        headers: { authorization: 'Bearer saml-secret' },
      } as unknown as AuthenticatedRequest;

      const result = await fixture.controller.samlLogout('2', mockRequest as unknown as Request, {
        subject: 'saml-user',
      });

      expect(result).toEqual({ OK: true });
      expect(sessionService.revokeAllUserSessions).toHaveBeenCalledWith(101);
      expect(fixture.ssoAudit.record).toHaveBeenCalledWith(
        expect.objectContaining({
          domain: 'sso',
          action: 'sso.provisioning.sessions_revoked',
          actor: expect.objectContaining({ id: null }),
          subject: { type: 'user', id: 101 },
        }),
      );
    });

    it('handles SAML provisioning delete', async () => {
      const usersService = fixture.module.get<UsersService>(UsersService);
      jest
        .spyOn(fixture.ssoService, 'getProviderByTypeAndIdWithConfiguration')
        .mockResolvedValueOnce(fixture.mockSamlProvider);

      (usersService.findOneBySSO as jest.Mock).mockResolvedValue({ id: 102 });

      const mockRequest = {
        headers: { authorization: 'Bearer saml-secret' },
      } as unknown as AuthenticatedRequest;

      const result = await fixture.controller.samlDeleteUser('2', mockRequest as unknown as Request, {
        subject: 'saml-user-2',
      });

      expect(result).toEqual({ OK: true });
      expect(usersService.deleteOne).toHaveBeenCalledWith(102);
    });

    it('handles SAML provisioning permission updates', async () => {
      const usersService = fixture.module.get<UsersService>(UsersService);
      const rbacService = fixture.module.get<RbacService>(RbacService);
      jest
        .spyOn(fixture.ssoService, 'getProviderByTypeAndIdWithConfiguration')
        .mockResolvedValueOnce(fixture.mockSamlProvider);

      (usersService.findOneBySSO as jest.Mock).mockResolvedValue({ id: 103 });

      const mockRequest = {
        headers: { authorization: 'Bearer saml-secret' },
      } as unknown as AuthenticatedRequest;

      const result = await fixture.controller.samlUpdatePermissions('2', mockRequest as unknown as Request, {
        subject: 'saml-user-3',
        roles: ['billing-role'],
      });

      expect(result).toEqual({ OK: true });
      // 'billing-role' → 'billing-manager' via SAML provider's roleMappings
      expect(rbacService.syncSsoRoles).toHaveBeenCalledWith(
        103,
        expect.arrayContaining([expect.objectContaining({ roleKey: 'billing-manager' })]),
        SSOProviderType.SAML,
        2,
      );
    });
  });

  describe('answers to an identity check', () => {
    const identityCheck = {
      userId: 7,
      sessionId: 'session-1',
      redirectTo: 'https://app.example/account?section=profile',
    };
    const run = async (type: SSOProviderType, isOwnIdentity: boolean) => {
      const identity = { providerType: type, providerId: 1, subject: 'person' };
      const request = {
        user: { id: 7 },
        headers: {},
        cookies: {},
        protocol: 'https',
      } as unknown as AuthenticatedRequest;
      markSsoIdentityCheck(request as never, { ...identityCheck, identity });
      const response = { redirect: jest.fn(), cookie: jest.fn() };
      const authService = fixture.module.get(AuthService);
      (authService.validateAuthenticationDetails as jest.Mock).mockResolvedValue(isOwnIdentity);
      if (type === SSOProviderType.OIDC) {
        await fixture.controller.oidcLoginCallback(request, undefined, response as never, '1');
      } else await fixture.controller.samlLoginCallback(request, response as never, '1');

      expect(authService.validateAuthenticationDetails).toHaveBeenCalledWith(7, {
        type: AuthenticationType.SSO,
        details: identity,
      });
      const sessions = fixture.module.get(SessionService);
      expect(sessions.createSession).not.toHaveBeenCalled();
      expect(sessions.createSsoSession).not.toHaveBeenCalled();
      expect(fixture.cookieConfigService.setAuthCookie).not.toHaveBeenCalled();
      expect(authService.addAuthenticationDetails).not.toHaveBeenCalled();
      return new URL(response.redirect.mock.calls[0][0]);
    };
    beforeEach(() => fixture.sessionStore.putEphemeralState.mockReset());

    it.each([SSOProviderType.OIDC, SSOProviderType.SAML])(
      '%s: remembers the own identity, without a sign-in',
      async (type) => {
        const target = await run(type, true);
        expect(target.origin + target.pathname).toBe('https://app.example/account');
        expect(Object.fromEntries(target.searchParams)).toEqual({ section: 'profile', identityCheck: 'confirmed' });
        expect(fixture.sessionStore.putEphemeralState).toHaveBeenCalledTimes(1);
      },
    );

    it.each([SSOProviderType.OIDC, SSOProviderType.SAML])('%s: refuses a different identity', async (type) => {
      jest.spyOn(Logger.prototype, 'warn').mockImplementationOnce(() => undefined);
      const target = await run(type, false);
      expect(target.searchParams.get('identityCheck')).toBe('SsoConfirmationMismatch');
      expect(fixture.sessionStore.putEphemeralState).not.toHaveBeenCalled();
      expect(fixture.identityAudit.record).toHaveBeenCalledWith(
        expect.objectContaining({
          action: 'identity.identity_check',
          outcome: 'failed',
          details: { method: 'sso', reason: 'sso_mismatch', providerId: 1 },
        }),
      );
    });
  });
});
