import { Test, TestingModule } from '@nestjs/testing';
import { BadRequestException, UnauthorizedException } from '@nestjs/common';
import { Request } from 'express';
import { LocalStrategy } from './local.strategy';
import { AuthService } from '../auth/auth.service';
import { TwoFactorService } from '../auth/two-factor.service';
import type { AuthenticatedSessionUser } from '@attraccess/application-models';
import { AuthenticationType } from '@attraccess/application-models';
import { UserDisabledException } from '../auth/errors/userDisabled.exception';

describe('LocalStrategy', () => {
  let localStrategy: LocalStrategy;
  let authService: AuthService;
  let twoFactorService: TwoFactorService;

  beforeEach(async () => {
    const module: TestingModule = await Test.createTestingModule({
      providers: [
        LocalStrategy,
        {
          provide: AuthService,
          useValue: {
            getUserByLoginIdentifierAndAuthenticationDetails: jest.fn(),
          },
        },
        {
          provide: TwoFactorService,
          useValue: {
            assertTwoFactorForLogin: jest.fn(),
          },
        },
      ],
    }).compile();

    localStrategy = module.get<LocalStrategy>(LocalStrategy);
    authService = module.get<AuthService>(AuthService);
    twoFactorService = module.get<TwoFactorService>(TwoFactorService);
  });

  it('should return a user if validation is successful', async () => {
    const user: Partial<AuthenticatedSessionUser> = { id: 1, username: 'testuser' }; // Mock user object
    jest
      .spyOn(authService, 'getUserByLoginIdentifierAndAuthenticationDetails')
      .mockResolvedValue(user as AuthenticatedSessionUser);

    const result = await localStrategy.validate({ body: {} } as Request, 'testuser', 'password2');
    expect(result).toEqual(user);
    expect(twoFactorService.assertTwoFactorForLogin).toHaveBeenCalledWith(
      user,
      undefined,
      undefined,
      expect.anything(),
    );
  });

  it('refuses credentials outside the request body without checking them', async () => {
    const outside = { body: {}, query: { username: 'testuser', password: 'password2' } } as unknown as Request;
    await expect(localStrategy.validate(outside, 'testuser', 'password2')).rejects.toBeInstanceOf(BadRequestException);
    expect(authService.getUserByLoginIdentifierAndAuthenticationDetails).not.toHaveBeenCalled();
  });

  it('refuses a disabled user before any two-factor prompt', async () => {
    jest
      .spyOn(authService, 'getUserByLoginIdentifierAndAuthenticationDetails')
      .mockRejectedValue(new UserDisabledException());

    await expect(localStrategy.validate({ body: {} } as Request, 'testuser', 'password')).rejects.toThrow(
      UserDisabledException,
    );
    expect(twoFactorService.assertTwoFactorForLogin).not.toHaveBeenCalled();
  });

  it('should throw an UnauthorizedException if validation fails', async () => {
    jest.spyOn(authService, 'getUserByLoginIdentifierAndAuthenticationDetails').mockResolvedValue(null);

    await expect(localStrategy.validate({ body: {} } as Request, 'testuser', 'wrongpassword')).rejects.toThrow(
      UnauthorizedException,
    );
    expect(twoFactorService.assertTwoFactorForLogin).not.toHaveBeenCalled();
  });
  it.each(['TwoFactorRequired', 'TwoFactorInvalidCode'])(
    'propagates %s only after credentials pass',
    async (message) => {
      const user = { id: 7 } as AuthenticatedSessionUser;
      jest.spyOn(authService, 'getUserByLoginIdentifierAndAuthenticationDetails').mockResolvedValue(user);
      jest.spyOn(twoFactorService, 'assertTwoFactorForLogin').mockRejectedValue(new UnauthorizedException(message));
      await expect(
        localStrategy.validate({ body: { twoFactorCode: '012345' } } as Request, ' user@example.com ', ' password '),
      ).rejects.toThrow(message);
      expect(authService.getUserByLoginIdentifierAndAuthenticationDetails).toHaveBeenCalledWith('user@example.com', {
        type: AuthenticationType.LOCAL_PASSWORD,
        details: { password: ' password ' },
      });
      expect(twoFactorService.assertTwoFactorForLogin).toHaveBeenCalledWith(
        user,
        '012345',
        undefined,
        expect.objectContaining({ actor: { id: 7, authenticationMethod: 'session' } }),
      );
    },
  );
  it('returns the user after a valid code', async () => {
    const user = { id: 7 } as AuthenticatedSessionUser;
    jest.spyOn(authService, 'getUserByLoginIdentifierAndAuthenticationDetails').mockResolvedValue(user);
    await expect(
      localStrategy.validate({ body: { twoFactorCode: '012345' } } as Request, 'user', 'password'),
    ).resolves.toBe(user);
    expect(twoFactorService.assertTwoFactorForLogin).toHaveBeenCalledWith(
      user,
      '012345',
      undefined,
      expect.objectContaining({ actor: { id: 7, authenticationMethod: 'session' } }),
    );
  });
});
