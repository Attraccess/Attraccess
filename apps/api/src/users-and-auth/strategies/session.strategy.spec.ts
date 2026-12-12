import { Test, TestingModule } from '@nestjs/testing';
import { ForbiddenException, ServiceUnavailableException, UnauthorizedException } from '@nestjs/common';
import { Request } from 'express';
import { SessionStrategy } from './session.strategy';
import { SessionService } from '../auth/session.service';
import { TwoFactorService } from '../auth/two-factor.service';
import { TwoFactorPolicy } from '../auth/two-factor.dto';
import type { AuthenticatedSessionUser } from '@attraccess/application-models';
import { RbacService } from '../rbac/rbac.service';
import { ApiTokenService } from '../auth/api-token/api-token.service';
import { AuthAuditLogger } from '../rate-limiting/auth-audit.logger';
import { AuthenticatedUser } from '@attraccess/plugins-backend-sdk';
import { SessionPermissionSync } from '../auth/sso/session-permission-sync';
import { setMcpDelegation } from './mcp-delegation';

describe('SessionStrategy', () => {
  let strategy: SessionStrategy;
  let sessionService: jest.Mocked<SessionService>;
  let twoFactorService: jest.Mocked<TwoFactorService>;
  let apiTokenService: jest.Mocked<ApiTokenService>;
  let rbacService: jest.Mocked<RbacService>;
  let ssoPermissionSync: { syncIfDue: jest.Mock };

  const mockUser: AuthenticatedSessionUser = {
    id: 1,
    username: 'testuser',
    email: 'test@example.com',
  } as AuthenticatedSessionUser;

  const buildModule = async () => {
    const mockSessionService = {
      authenticateSession: jest.fn(),
    };
    const mockTwoFactorService = {
      getGateStatus: jest.fn(),
      isRecoveryPending: jest.fn().mockResolvedValue(false),
    };

    const module: TestingModule = await Test.createTestingModule({
      providers: [
        SessionStrategy,
        {
          provide: SessionService,
          useValue: mockSessionService,
        },
        {
          provide: TwoFactorService,
          useValue: mockTwoFactorService,
        },
        {
          provide: RbacService,
          useValue: { getEffectivePermissions: jest.fn().mockResolvedValue(new Set<string>()) },
        },
        {
          provide: ApiTokenService,
          useValue: { authenticate: jest.fn().mockResolvedValue(null) },
        },
        {
          provide: AuthAuditLogger,
          useValue: { log: jest.fn() },
        },
        { provide: SessionPermissionSync, useValue: ssoPermissionSync },
      ],
    }).compile();

    strategy = module.get<SessionStrategy>(SessionStrategy);
    sessionService = module.get(SessionService);
    twoFactorService = module.get(TwoFactorService);
    apiTokenService = module.get(ApiTokenService);
    rbacService = module.get(RbacService);
    twoFactorService.getGateStatus.mockResolvedValue({
      enabled: true,
      required: false,
      policy: TwoFactorPolicy.OPTIONAL,
    });
  };

  beforeEach(async () => {
    ssoPermissionSync = { syncIfDue: jest.fn().mockResolvedValue('skipped') };
    await buildModule();
  });

  describe('validate', () => {
    it('restricts API token permissions to the owner current permissions', async () => {
      const mockRequest = {
        headers: { authorization: 'Bearer api-token' },
        cookies: {},
        path: '/api/resources',
      } as Request;
      apiTokenService.authenticate.mockResolvedValue({
        user: mockUser,
        apiToken: { id: 4, permissionKeys: ['resources.read', 'resources.write'] },
      } as never);
      rbacService.getEffectivePermissions.mockResolvedValue(new Set(['resources.read', 'users.api-tokens.manage']));

      const result = (await strategy.validate(mockRequest)) as AuthenticatedUser;

      expect(Array.from(result.effectivePermissions ?? [])).toEqual(['resources.read']);
      expect(result.authenticationMethod).toBe('api-token');
      expect(result.apiTokenId).toBe(4);
      expect(rbacService.getEffectivePermissions).toHaveBeenCalledWith(mockUser.id, true);
      expect(twoFactorService.getGateStatus).not.toHaveBeenCalled();
    });

    describe('while a two-factor recovery is pending', () => {
      const tokenRequest = (path: string) =>
        ({ headers: { authorization: 'Bearer api-token' }, cookies: {}, path }) as Request;
      beforeEach(() => {
        apiTokenService.authenticate.mockResolvedValue({
          user: mockUser,
          apiToken: { id: 4, permissionKeys: ['resources.read'] },
        } as never);
        rbacService.getEffectivePermissions.mockResolvedValue(new Set(['resources.read', 'users.api-tokens.manage']));
        twoFactorService.isRecoveryPending.mockResolvedValue(true);
      });

      it('refuses an API token like a session, so the token works again once the recovery is done', async () => {
        await expect(strategy.validate(tokenRequest('/api/resources'))).rejects.toThrow(
          new ForbiddenException('TwoFactorSetupRequired'),
        );
      });

      it('lets an API token reach the setup paths', async () => {
        await expect(strategy.validate(tokenRequest('/api/auth/two-factor'))).resolves.toBeDefined();
      });

      it('refuses an API token on the own-account paths beyond reading the profile', async () => {
        await expect(strategy.validate(tokenRequest('/api/users/me/api-tokens'))).rejects.toThrow(
          new ForbiddenException('TwoFactorSetupRequired'),
        );
      });
    });

    // ATT-843, documented in the setup docs: the session strategy does not look at the email verification flag. An
    // account whose email address changed (which clears the flag) keeps its sessions and API tokens.
    describe('an account with an unverified email address', () => {
      const unverified = { ...mockUser, isEmailVerified: false } as AuthenticatedSessionUser;

      it('keeps its session', async () => {
        sessionService.authenticateSession.mockResolvedValue({
          user: unverified,
          session: { id: 'stable-session', ssoContext: null },
        });
        const result = await strategy.validate({
          headers: { authorization: 'Bearer session-token' },
          cookies: {},
          path: '/api/resources',
        } as Request);
        expect(result.id).toBe(unverified.id);
      });

      it('keeps its API token', async () => {
        apiTokenService.authenticate.mockResolvedValue({
          user: unverified,
          apiToken: { id: 4, permissionKeys: ['resources.read'] },
        } as never);
        rbacService.getEffectivePermissions.mockResolvedValue(new Set(['resources.read', 'users.api-tokens.manage']));
        const result = await strategy.validate({
          headers: { authorization: 'Bearer api-token' },
          cookies: {},
          path: '/api/resources',
        } as Request);
        expect(result.id).toBe(unverified.id);
      });
    });

    // ATT-1549: an account disabled after sign-in loses its sessions on the next request.
    describe('a disabled account', () => {
      const disabled = { ...mockUser, isDisabled: true } as AuthenticatedSessionUser;

      it.each([
        ['a bearer session token', { authorization: 'Bearer session-token' }, {}],
        ['a session cookie', {}, { 'auth-session': 'session-token' }],
      ])(
        'is refused with 401 for %s, before the SSO re-sync and the permission load',
        async (_name, headers, cookies) => {
          sessionService.authenticateSession.mockResolvedValue({
            user: disabled,
            session: { id: 'stable-session', ssoContext: null },
          });

          const result = strategy.validate({ headers, cookies, path: '/api/users/me' } as unknown as Request);

          await expect(result).rejects.toBeInstanceOf(UnauthorizedException);
          await expect(result).rejects.toThrow('UserDisabledException');
          expect(ssoPermissionSync.syncIfDue).not.toHaveBeenCalled();
          expect(rbacService.getEffectivePermissions).not.toHaveBeenCalled();
        },
      );

      it('answers 401 when the token service does not resolve the API token (it refuses disabled owners: api-token.service.spec)', async () => {
        apiTokenService.authenticate.mockResolvedValue(null);
        sessionService.authenticateSession.mockResolvedValue(null);

        await expect(
          strategy.validate({ headers: { authorization: 'Bearer api-token' }, cookies: {}, path: '/api/x' } as Request),
        ).rejects.toBeInstanceOf(UnauthorizedException);
      });
    });

    describe('display name on the principal', () => {
      const namedUser = (): AuthenticatedSessionUser =>
        ({ id: 7, username: 'ada', firstName: ' Ada ', lastName: 'Lovelace', email: 'ada@example.com' }) as never;

      it('gives a session principal the display name', async () => {
        sessionService.authenticateSession.mockResolvedValue({
          user: namedUser(),
          session: { id: 'stable-session', ssoContext: null },
        });

        const result = (await strategy.validate({
          headers: { authorization: 'Bearer session-token' },
          cookies: {},
          path: '/api/users/me',
        } as Request)) as AuthenticatedUser;

        expect(result.displayName).toBe('Ada Lovelace');
      });

      it('gives an API token principal the display name', async () => {
        apiTokenService.authenticate.mockResolvedValue({
          user: namedUser(),
          apiToken: { id: 4, permissionKeys: ['resources.read'] },
        } as never);
        rbacService.getEffectivePermissions.mockResolvedValue(new Set(['resources.read', 'users.api-tokens.manage']));

        const result = (await strategy.validate({
          headers: { authorization: 'Bearer api-token' },
          cookies: {},
          path: '/api/resources',
        } as Request)) as AuthenticatedUser;

        expect(result.displayName).toBe('Ada Lovelace');
      });

      it('falls back to the username and recomputes a stale display name on a reused object', async () => {
        const user = { ...namedUser(), firstName: null, lastName: null, displayName: 'Old Name' };
        sessionService.authenticateSession.mockResolvedValue({
          user,
          session: { id: 'stable-session', ssoContext: null },
        });

        const result = (await strategy.validate({
          headers: { authorization: 'Bearer session-token' },
          cookies: {},
          path: '/api/users/me',
        } as Request)) as AuthenticatedUser;

        expect(result.displayName).toBe('ada');
      });

      it('leaves an entity getter alone instead of assigning to it', async () => {
        class EntityLike {
          id = 7;
          username = 'ada';
          firstName = 'Ada';
          lastName = null;
          get displayName() {
            return 'from getter';
          }
        }
        sessionService.authenticateSession.mockResolvedValue({
          user: new EntityLike() as never,
          session: { id: 'stable-session', ssoContext: null },
        });

        const result = (await strategy.validate({
          headers: { authorization: 'Bearer session-token' },
          cookies: {},
          path: '/api/users/me',
        } as Request)) as AuthenticatedUser;

        expect(result.displayName).toBe('from getter');
      });
    });

    it('rejects API tokens when the owner loses API token management permission', async () => {
      const mockRequest = {
        headers: { authorization: 'Bearer api-token' },
        cookies: {},
        path: '/api/resources',
      } as Request;
      apiTokenService.authenticate.mockResolvedValue({
        user: mockUser,
        apiToken: { id: 4, permissionKeys: ['resources.read'] },
      } as never);
      rbacService.getEffectivePermissions.mockResolvedValue(new Set(['resources.read']));

      await expect(strategy.validate(mockRequest)).rejects.toThrow(
        new UnauthorizedException('API token permission revoked'),
      );
      expect(rbacService.getEffectivePermissions).toHaveBeenCalledWith(mockUser.id, true);
    });

    it('should validate user with valid session token from Authorization header', async () => {
      const mockRequest = {
        headers: {
          authorization: 'Bearer valid-session-token',
        },
        cookies: {},
        path: '/api/users/me',
      } as Request;

      sessionService.authenticateSession.mockResolvedValue({
        user: mockUser,
        session: { id: 'stable-session', ssoContext: null },
      });

      const result = await strategy.validate(mockRequest);

      expect(result).toEqual(mockUser);
      expect(sessionService.authenticateSession).toHaveBeenCalledWith('valid-session-token');
    });

    it('should validate user with valid session token from cookie', async () => {
      const mockRequest = {
        headers: {},
        cookies: {
          'auth-session': 'valid-session-token',
        },
        path: '/api/users/me',
      } as Request;

      sessionService.authenticateSession.mockResolvedValue({
        user: mockUser,
        session: { id: 'stable-session', ssoContext: null },
      });

      const result = await strategy.validate(mockRequest);

      expect(result).toEqual(mockUser);
      expect(sessionService.authenticateSession).toHaveBeenCalledWith('valid-session-token');
    });

    it('should prioritize Authorization header over cookie', async () => {
      const mockRequest = {
        headers: {
          authorization: 'Bearer header-token',
        },
        cookies: {
          'auth-session': 'cookie-token',
        },
        path: '/api/users/me',
      } as Request;

      sessionService.authenticateSession.mockResolvedValue({
        user: mockUser,
        session: { id: 'stable-session', ssoContext: null },
      });

      const result = await strategy.validate(mockRequest);

      expect(result).toEqual(mockUser);
      expect(sessionService.authenticateSession).toHaveBeenCalledWith('header-token');
    });

    it('should throw UnauthorizedException when no token is provided', async () => {
      const mockRequest = {
        headers: {},
        cookies: {},
      } as Request;

      await expect(strategy.validate(mockRequest)).rejects.toThrow(
        new UnauthorizedException('No session token provided'),
      );

      expect(sessionService.authenticateSession).not.toHaveBeenCalled();
    });

    it('should throw UnauthorizedException when session is invalid', async () => {
      const mockRequest = {
        headers: {
          authorization: 'Bearer invalid-token',
        },
        cookies: {},
        path: '/api/users/me',
      } as Request;

      sessionService.authenticateSession.mockResolvedValue(null);

      await expect(strategy.validate(mockRequest)).rejects.toThrow(
        new UnauthorizedException('Invalid or expired session'),
      );

      expect(sessionService.authenticateSession).toHaveBeenCalledWith('invalid-token');
    });

    it('should handle malformed Authorization header', async () => {
      const mockRequest = {
        headers: {
          authorization: 'InvalidFormat',
        },
        cookies: {},
      } as Request;

      await expect(strategy.validate(mockRequest)).rejects.toThrow(
        new UnauthorizedException('No session token provided'),
      );

      expect(sessionService.authenticateSession).not.toHaveBeenCalled();
    });

    it('should handle empty Bearer token', async () => {
      const mockRequest = {
        headers: {
          authorization: 'Bearer ',
        },
        cookies: {},
      } as Request;

      await expect(strategy.validate(mockRequest)).rejects.toThrow(
        new UnauthorizedException('No session token provided'),
      );

      expect(sessionService.authenticateSession).not.toHaveBeenCalled();
    });

    it('should handle session service throwing error', async () => {
      const mockRequest = {
        headers: {
          authorization: 'Bearer valid-token',
        },
        cookies: {},
        path: '/api/users/me',
      } as Request;

      sessionService.authenticateSession.mockRejectedValue(new Error('Database error'));

      await expect(strategy.validate(mockRequest)).rejects.toThrow('Database error');

      expect(sessionService.authenticateSession).toHaveBeenCalledWith('valid-token');
    });

    it.each([
      ['a lock timeout', Object.assign(new Error('canceling statement due to lock timeout'), { code: '55P03' })],
      [
        'a driver statement timeout',
        Object.assign(new Error('canceling statement due to statement timeout'), { driverError: { code: '57014' } }),
      ],
    ])('answers 503, not 401, when %s hits the database during authentication', async (_name, busy) => {
      const mockRequest = {
        headers: { authorization: 'Bearer valid-token' },
        cookies: {},
        path: '/api/users/me',
      } as Request;
      sessionService.authenticateSession.mockRejectedValue(busy);

      await expect(strategy.validate(mockRequest)).rejects.toBeInstanceOf(ServiceUnavailableException);
    });

    it('should block access when 2FA setup is required', async () => {
      const mockRequest = {
        headers: {
          authorization: 'Bearer valid-token',
        },
        cookies: {},
        path: '/api/resources',
      } as Request;

      sessionService.authenticateSession.mockResolvedValue({
        user: mockUser,
        session: { id: 'stable-session', ssoContext: null },
      });
      twoFactorService.getGateStatus.mockResolvedValue({
        enabled: false,
        required: true,
        policy: TwoFactorPolicy.REQUIRED_FOR_ALL,
      });

      await expect(strategy.validate(mockRequest)).rejects.toThrow(new ForbiddenException('TwoFactorSetupRequired'));
    });

    it('blocks a recovery session everywhere except the two-factor setup paths', async () => {
      const mockRequest = {
        headers: { authorization: 'Bearer valid-token' },
        cookies: {},
        path: '/api/resources',
      } as Request;
      sessionService.authenticateSession.mockResolvedValue({
        user: mockUser,
        session: { id: 'stable-session', ssoContext: null },
      });
      twoFactorService.getGateStatus.mockResolvedValue({
        enabled: true,
        required: false,
        policy: TwoFactorPolicy.OPTIONAL,
        recoveryRequired: true,
      });

      await expect(strategy.validate(mockRequest)).rejects.toThrow(new ForbiddenException('TwoFactorSetupRequired'));
      await expect(
        strategy.validate({ ...mockRequest, path: '/api/auth/two-factor/verify' } as Request),
      ).resolves.toBeDefined();
      await expect(
        strategy.validate({ ...mockRequest, path: '/api/users/5/two-factor/recovery' } as Request),
      ).rejects.toThrow(new ForbiddenException('TwoFactorSetupRequired'));
    });

    it('gives a recovery session only setup, session and profile reading, not the rest of the setup gate', async () => {
      const mockRequest = { headers: { authorization: 'Bearer valid-token' }, cookies: {} } as Request;
      sessionService.authenticateSession.mockResolvedValue({
        user: mockUser,
        session: { id: 'stable-session', ssoContext: null },
      });
      twoFactorService.getGateStatus.mockResolvedValue({
        enabled: true,
        required: false,
        policy: TwoFactorPolicy.OPTIONAL,
        recoveryRequired: true,
      });
      const at = (path: string) => strategy.validate({ ...mockRequest, path } as Request);

      for (const path of [
        '/api/auth/two-factor',
        '/api/auth/two-factor/setup',
        '/api/users/me',
        '/api/users/me/locale',
        '/api/auth/session/refresh',
      ]) {
        await expect(at(path)).resolves.toBeDefined();
      }
      for (const path of [
        '/api/users/me/api-tokens',
        '/api/users/me/email',
        '/api/users/me/delete-request',
        '/api/auth/two-factor/policy',
        '/api/auth/two-factor/recovery-codes',
        '/api/auth/passkey/register/options',
      ]) {
        await expect(at(path)).rejects.toThrow(new ForbiddenException('TwoFactorSetupRequired'));
      }
    });

    it('keeps the wider setup gate for a user who only has to set up two-factor sign-in', async () => {
      const mockRequest = {
        headers: { authorization: 'Bearer valid-token' },
        cookies: {},
        path: '/api/users/me/api-tokens',
      } as Request;
      sessionService.authenticateSession.mockResolvedValue({
        user: mockUser,
        session: { id: 'stable-session', ssoContext: null },
      });
      twoFactorService.getGateStatus.mockResolvedValue({
        enabled: false,
        required: true,
        policy: TwoFactorPolicy.REQUIRED_FOR_ALL,
        recoveryRequired: false,
      });

      await expect(strategy.validate(mockRequest)).resolves.toBeDefined();
    });

    describe('SSO permission re-sync', () => {
      const session = { id: 'stable-session', ssoContext: null };
      const sessionRequest = () =>
        ({
          headers: { authorization: 'Bearer valid-session-token' },
          cookies: {},
          path: '/api/users/me',
        }) as Request;

      beforeEach(() => {
        sessionService.authenticateSession.mockResolvedValue({ user: mockUser, session } as never);
      });

      it('calls syncIfDue with the session and user id without force', async () => {
        await strategy.validate(sessionRequest());

        expect(ssoPermissionSync.syncIfDue).toHaveBeenCalledTimes(1);
        expect(ssoPermissionSync.syncIfDue).toHaveBeenCalledWith(session, mockUser.id);
      });

      it('rejects revoked sessions before computing effective permissions', async () => {
        ssoPermissionSync.syncIfDue.mockResolvedValue('revoked');

        await expect(strategy.validate(sessionRequest())).rejects.toThrow(
          new UnauthorizedException('Session was ended by the identity provider'),
        );
        expect(rbacService.getEffectivePermissions).not.toHaveBeenCalled();
        expect(twoFactorService.getGateStatus).not.toHaveBeenCalled();
      });

      it.each(['updated', 'unchanged', 'skipped', 'failed'])(
        'passes through when the outcome is %s',
        async (outcome) => {
          ssoPermissionSync.syncIfDue.mockResolvedValue(outcome);

          const result = await strategy.validate(sessionRequest());

          expect(result).toEqual(mockUser);
          expect(rbacService.getEffectivePermissions).toHaveBeenCalledWith(mockUser.id);
        },
      );

      it('does not authenticate the request when the sync breaks its contract and throws', async () => {
        ssoPermissionSync.syncIfDue.mockRejectedValue(new Error('sync exploded'));

        await expect(strategy.validate(sessionRequest())).rejects.toThrow('sync exploded');
        expect(rbacService.getEffectivePermissions).not.toHaveBeenCalled();
      });
    });
  });

  describe('MCP OAuth delegation', () => {
    const delegatedRequest = (permissionKeys: string[], path = '/api/resources') => {
      const request = { headers: {}, cookies: {}, path } as Request;
      setMcpDelegation(request, { user: { ...mockUser }, permissionKeys, grantId: 'grant-1', clientId: 'client-1' });
      return request;
    };

    it('grants the approved permissions intersected with the current ones, without any token or session lookup', async () => {
      rbacService.getEffectivePermissions.mockResolvedValue(new Set(['resources.read', 'users.read']));

      const result = (await strategy.validate(
        delegatedRequest(['resources.read', 'resources.write']),
      )) as AuthenticatedUser;

      expect(Array.from(result.effectivePermissions ?? [])).toEqual(['resources.read']);
      expect(result.authenticationMethod).toBe('mcp-oauth');
      expect(rbacService.getEffectivePermissions).toHaveBeenCalledWith(mockUser.id, true);
      expect(sessionService.authenticateSession).not.toHaveBeenCalled();
      expect(apiTokenService.authenticate).not.toHaveBeenCalled();
    });

    it('gives the delegated principal the display name', async () => {
      const request = { headers: {}, cookies: {}, path: '/api/resources' } as Request;
      const user = { ...mockUser, firstName: 'Ada', lastName: 'Lovelace' } as AuthenticatedSessionUser;
      setMcpDelegation(request, { user, permissionKeys: [], grantId: 'grant-1', clientId: 'client-1' });

      const result = (await strategy.validate(request)) as AuthenticatedUser;

      expect(result.displayName).toBe('Ada Lovelace');
    });

    it('still blocks a user whose required two-factor setup is missing', async () => {
      twoFactorService.getGateStatus.mockResolvedValue({
        enabled: false,
        required: true,
        policy: TwoFactorPolicy.REQUIRED,
      });

      await expect(strategy.validate(delegatedRequest(['resources.read']))).rejects.toBeInstanceOf(ForbiddenException);
    });

    it('lets the two-factor setup pages through', async () => {
      twoFactorService.getGateStatus.mockResolvedValue({
        enabled: false,
        required: true,
        policy: TwoFactorPolicy.REQUIRED,
      });

      await expect(strategy.validate(delegatedRequest(['resources.read'], '/api/users/me'))).resolves.toBeDefined();
    });
  });
});
