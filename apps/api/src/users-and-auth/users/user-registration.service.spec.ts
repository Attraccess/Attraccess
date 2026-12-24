import { registerUserRegistrationServiceFixture } from './user-registration.service.user-registration-service.test-fixture';
import { AuthenticationType, type CredentialRecord, type UserRecord } from '@attraccess/application-models';
import { BadRequestException, ForbiddenException } from '@nestjs/common';
import { CreateUserDto } from './dtos/createUser.dto';
import { ForbiddenSignupDomainException } from './errors/forbiddenSignupDomain.exception';

describe('UserRegistrationService', () => {
  const fixture = registerUserRegistrationServiceFixture();

  describe('createOne', () => {
    it('should create a new user', async () => {
      fixture.settingsRows.findValue.mockResolvedValue('*');
      const user = {
        id: 1,
        username: 'testuser',
        email: 'test@example.com',
      } as UserRecord;

      jest.spyOn(fixture.usersService, 'createOne').mockResolvedValue(user);
      jest.spyOn(fixture.authService, 'generateEmailVerificationToken').mockResolvedValue('verification-token');
      jest.spyOn(fixture.authService, 'addAuthenticationDetails').mockResolvedValue({
        id: 1,
        userId: 1,
        type: AuthenticationType.LOCAL_PASSWORD,
        password: 'hashed-password',
        user: {} as UserRecord,
      });

      const createUserDto: CreateUserDto = {
        username: 'testuser',
        email: 'test@example.com',
        password: 'password',
        strategy: AuthenticationType.LOCAL_PASSWORD,
      };

      const response = await fixture.service.createOne(createUserDto);
      expect(response).toEqual(user);
      expect(fixture.authService.addAuthenticationDetails).toHaveBeenCalledWith(
        user.id,
        { type: AuthenticationType.LOCAL_PASSWORD, details: { password: createUserDto.password } },
        expect.anything(),
        'hashed-password',
      );
      expect(fixture.emailService.sendVerificationEmail).toHaveBeenCalledWith(user, 'verification-token');
      expect(fixture.usersService.withTransaction).toHaveBeenCalled();
      expect(fixture.usersService.recordCreatedUser).toHaveBeenCalledWith(user);
    });

    it('sends the verification email after the registration transaction commits', async () => {
      fixture.settingsRows.findValue.mockResolvedValue('*');
      const user = { id: 1, username: 'testuser', email: 'test@example.com' } as UserRecord;
      jest.spyOn(fixture.usersService, 'createOne').mockResolvedValue(user);
      jest.spyOn(fixture.authService, 'addAuthenticationDetails').mockResolvedValue({ id: 1 } as CredentialRecord);
      jest.spyOn(fixture.authService, 'generateEmailVerificationToken').mockResolvedValue('verification-token');
      jest.spyOn(fixture.usersService, 'withTransaction').mockImplementation(async (handler) => {
        const result = await handler({} as never);
        expect(fixture.emailService.sendVerificationEmail).not.toHaveBeenCalled();
        return result;
      });

      await fixture.service.createOne({
        username: 'testuser',
        email: 'test@example.com',
        password: 'password',
        strategy: AuthenticationType.LOCAL_PASSWORD,
      });

      expect(fixture.emailService.sendVerificationEmail).toHaveBeenCalledWith(user, 'verification-token');
    });

    it('should throw if email domain is not whitelisted', async () => {
      fixture.settingsRows.findValue.mockResolvedValue('example.com, allowed.com');

      const createUserDto: CreateUserDto = {
        username: 'testuser',
        email: 'notallowed@bar.com',
        password: 'password',
        strategy: AuthenticationType.LOCAL_PASSWORD,
      };

      await expect(fixture.service.createOne(createUserDto)).rejects.toBeInstanceOf(ForbiddenSignupDomainException);
    });

    it('should allow when email domain is whitelisted', async () => {
      fixture.settingsRows.findValue.mockResolvedValue('allowed.com');
      const user = {
        id: 2,
        username: 'alice',
        email: 'alice@allowed.com',
      } as UserRecord;

      jest.spyOn(fixture.usersService, 'createOne').mockResolvedValue(user);
      jest.spyOn(fixture.authService, 'generateEmailVerificationToken').mockResolvedValue('verification-token');
      jest.spyOn(fixture.authService, 'addAuthenticationDetails').mockResolvedValue({
        id: 2,
        userId: 2,
        type: AuthenticationType.LOCAL_PASSWORD,
        password: 'hashed',
        user: {} as UserRecord,
      });

      const dto: CreateUserDto = {
        username: 'alice',
        email: 'alice@allowed.com',
        password: 'password',
        strategy: AuthenticationType.LOCAL_PASSWORD,
      };

      const response = await fixture.service.createOne(dto);
      expect(response).toEqual(user);
      expect(fixture.emailService.sendVerificationEmail).toHaveBeenCalledWith(user, 'verification-token');
    });

    it('fails before registration when SMTP is not configured', async () => {
      fixture.settingsRows.findValue.mockResolvedValue('*');
      jest
        .spyOn(fixture.emailService, 'assertSmtpConfigured')
        .mockRejectedValue(new Error('SMTP configuration not set'));

      const result = fixture.service.createOne({
        username: 'testuser',
        email: 'test@example.com',
        password: 'password',
        strategy: AuthenticationType.LOCAL_PASSWORD,
      });

      await expect(result).rejects.toBeInstanceOf(BadRequestException);
      await expect(result).rejects.toMatchObject({
        response: {
          message: 'SMTP is not configured. Configure email before sending email.',
          statusCode: 400,
        },
      });
      expect(fixture.usersService.withTransaction).not.toHaveBeenCalled();
      expect(fixture.usersService.rollbackFailedRegistration).not.toHaveBeenCalled();
      expect(fixture.usersService.recordCreatedUser).not.toHaveBeenCalled();
      expect(fixture.emailService.sendVerificationEmail).not.toHaveBeenCalled();
    });

    it('rolls back the registration when sending the verification email fails', async () => {
      fixture.settingsRows.findValue.mockResolvedValue('*');
      const user = { id: 1, username: 'testuser', email: 'test@example.com' } as UserRecord;
      jest.spyOn(fixture.usersService, 'createOne').mockResolvedValue(user);
      jest.spyOn(fixture.authService, 'addAuthenticationDetails').mockResolvedValue({ id: 1 } as CredentialRecord);
      jest.spyOn(fixture.authService, 'generateEmailVerificationToken').mockResolvedValue('verification-token');
      jest
        .spyOn(fixture.emailService, 'sendVerificationEmail')
        .mockRejectedValue(Object.assign(new Error('SMTP unavailable'), { code: 'ECONNREFUSED' }));

      await expect(
        fixture.service.createOne({
          username: 'testuser',
          email: 'test@example.com',
          password: 'password',
          strategy: AuthenticationType.LOCAL_PASSWORD,
        }),
      ).rejects.toMatchObject({ response: { message: 'EmailSendFailed', statusCode: 503 } });
      expect(fixture.usersService.rollbackFailedRegistration).toHaveBeenCalledWith(user);
      expect(fixture.usersService.recordCreatedUser).not.toHaveBeenCalled();
    });

    it('completes the registration when the account stays after a mail failure', async () => {
      fixture.settingsRows.findValue.mockResolvedValue('*');
      const user = { id: 1, username: 'testuser', email: 'test@example.com' } as UserRecord;
      jest.spyOn(fixture.usersService, 'createOne').mockResolvedValue(user);
      jest.spyOn(fixture.usersService, 'rollbackFailedRegistration').mockResolvedValue(false);
      jest.spyOn(fixture.authService, 'addAuthenticationDetails').mockResolvedValue({ id: 1 } as CredentialRecord);
      jest.spyOn(fixture.authService, 'generateEmailVerificationToken').mockResolvedValue('verification-token');
      jest.spyOn(fixture.emailService, 'sendVerificationEmail').mockRejectedValue(new Error('SMTP timeout'));

      await expect(
        fixture.service.createOne({
          username: 'testuser',
          email: 'test@example.com',
          password: 'password',
          strategy: AuthenticationType.LOCAL_PASSWORD,
        }),
      ).resolves.toEqual(user);
      expect(fixture.usersService.recordCreatedUser).toHaveBeenCalledWith(user);
    });

    it('does not map transaction failures as email-send failures', async () => {
      fixture.settingsRows.findValue.mockResolvedValue('*');
      const transactionError = Object.assign(new Error('Database unavailable'), { code: 'ECONNREFUSED' });
      jest.spyOn(fixture.usersService, 'withTransaction').mockRejectedValue(transactionError);

      await expect(
        fixture.service.createOne({
          username: 'testuser',
          email: 'test@example.com',
          password: 'password',
          strategy: AuthenticationType.LOCAL_PASSWORD,
        }),
      ).rejects.toBe(transactionError);
      expect(fixture.emailService.sendVerificationEmail).not.toHaveBeenCalled();
    });

    it('hashes the password before opening the registration transaction', async () => {
      fixture.settingsRows.findValue.mockResolvedValue('*');
      const user = { id: 1, username: 'testuser', email: 'test@example.com' } as UserRecord;
      jest.spyOn(fixture.usersService, 'createOne').mockResolvedValue(user);
      jest.spyOn(fixture.authService, 'addAuthenticationDetails').mockResolvedValue({ id: 1 } as CredentialRecord);
      jest.spyOn(fixture.authService, 'generateEmailVerificationToken').mockResolvedValue('verification-token');
      jest.spyOn(fixture.usersService, 'withTransaction').mockImplementation(async (handler) => {
        expect(fixture.authService.hashPassword).toHaveBeenCalledWith('password');
        return handler({} as never);
      });

      await fixture.service.createOne({
        username: 'testuser',
        email: 'test@example.com',
        password: 'password',
        strategy: AuthenticationType.LOCAL_PASSWORD,
      });
    });
  });

  describe('createOne with overwriteFirstTimeAdmin', () => {
    const unverifiedAdmin = {
      id: 1,
      username: 'admin',
      email: 'wrong@example.com',
      isEmailVerified: false,
    } as UserRecord;

    const newAdmin = { ...unverifiedAdmin, id: 2, email: 'correct@example.com' } as UserRecord;

    const dto: CreateUserDto & { overwriteFirstTimeAdmin: true } = {
      username: 'admin',
      email: 'correct@example.com',
      password: 'password123',
      strategy: AuthenticationType.LOCAL_PASSWORD,
      overwriteFirstTimeAdmin: true,
    };

    beforeEach(() => {
      fixture.settingsRows.findValue.mockResolvedValue('*');
    });

    it('creates the replacement administrator before deleting the existing unverified admin', async () => {
      jest.spyOn(fixture.usersService, 'releaseFirstTimeSetupAdminIdentifiers').mockResolvedValue(unverifiedAdmin);
      jest.spyOn(fixture.usersService, 'deleteOne').mockResolvedValue(undefined);
      jest.spyOn(fixture.usersService, 'createOne').mockResolvedValue(newAdmin);
      jest.spyOn(fixture.authService, 'generateEmailVerificationToken').mockResolvedValue('verification-token');
      jest.spyOn(fixture.authService, 'addAuthenticationDetails').mockResolvedValue({
        id: 1,
        userId: newAdmin.id,
        type: AuthenticationType.LOCAL_PASSWORD,
        password: 'hashed',
        user: {} as UserRecord,
      });

      const result = await fixture.service.createOne(dto);

      expect(fixture.usersService.deleteOne).toHaveBeenCalledWith(unverifiedAdmin.id);
      expect(fixture.usersService.releaseFirstTimeSetupAdminIdentifiers).toHaveBeenCalledWith(expect.anything());
      expect(fixture.usersService.createOne).toHaveBeenCalledWith(
        expect.objectContaining({ isFirstTimeSetupAdmin: true }),
        expect.anything(),
        { excludedUserIdFromLicenseUsage: unverifiedAdmin.id },
      );
      expect(fixture.emailService.sendVerificationEmail).toHaveBeenCalledWith(newAdmin, 'verification-token');
      expect((fixture.emailService.sendVerificationEmail as jest.Mock).mock.invocationCallOrder[0]).toBeLessThan(
        (fixture.usersService.deleteOne as jest.Mock).mock.invocationCallOrder[0],
      );
      expect(result).toEqual(newAdmin);
    });

    it('preserves the existing administrator when SMTP is not configured', async () => {
      jest
        .spyOn(fixture.emailService, 'assertSmtpConfigured')
        .mockRejectedValue(new Error('SMTP configuration not set'));

      await expect(fixture.service.createOne(dto)).rejects.toBeInstanceOf(BadRequestException);

      expect(fixture.usersService.deleteOne).not.toHaveBeenCalled();
      expect(fixture.usersService.createOne).not.toHaveBeenCalled();
      expect(fixture.usersService.rollbackFailedRegistration).not.toHaveBeenCalled();
    });

    it('preserves the existing administrator when sending the replacement verification email fails', async () => {
      jest.spyOn(fixture.usersService, 'releaseFirstTimeSetupAdminIdentifiers').mockResolvedValue(unverifiedAdmin);
      jest.spyOn(fixture.usersService, 'createOne').mockResolvedValue(newAdmin);
      jest.spyOn(fixture.authService, 'generateEmailVerificationToken').mockResolvedValue('verification-token');
      jest.spyOn(fixture.authService, 'addAuthenticationDetails').mockResolvedValue({ id: 1 } as CredentialRecord);
      jest
        .spyOn(fixture.emailService, 'sendVerificationEmail')
        .mockRejectedValue(Object.assign(new Error('SMTP unavailable'), { code: 'ECONNREFUSED' }));

      await expect(fixture.service.createOne(dto)).rejects.toMatchObject({
        response: { message: 'EmailSendFailed', statusCode: 503 },
      });

      expect(fixture.usersService.rollbackFirstTimeSetupAdminReplacement).toHaveBeenCalledWith(
        newAdmin,
        unverifiedAdmin,
      );
      expect(fixture.usersService.deleteOne).not.toHaveBeenCalled();
    });

    it('still deletes the existing administrator when the replacement stays after a mail failure', async () => {
      jest.spyOn(fixture.usersService, 'releaseFirstTimeSetupAdminIdentifiers').mockResolvedValue(unverifiedAdmin);
      jest.spyOn(fixture.usersService, 'rollbackFirstTimeSetupAdminReplacement').mockResolvedValue(false);
      jest.spyOn(fixture.usersService, 'createOne').mockResolvedValue(newAdmin);
      jest.spyOn(fixture.authService, 'generateEmailVerificationToken').mockResolvedValue('verification-token');
      jest.spyOn(fixture.authService, 'addAuthenticationDetails').mockResolvedValue({ id: 1 } as CredentialRecord);
      jest.spyOn(fixture.emailService, 'sendVerificationEmail').mockRejectedValue(new Error('SMTP timeout'));

      await expect(fixture.service.createOne(dto)).resolves.toEqual(newAdmin);

      expect(fixture.usersService.deleteOne).toHaveBeenCalledWith(unverifiedAdmin.id);
    });

    it('passes on a rollback that fails', async () => {
      const rollbackError = new Error('Database unavailable');
      jest.spyOn(fixture.usersService, 'releaseFirstTimeSetupAdminIdentifiers').mockResolvedValue(unverifiedAdmin);
      jest.spyOn(fixture.usersService, 'rollbackFirstTimeSetupAdminReplacement').mockRejectedValue(rollbackError);
      jest.spyOn(fixture.usersService, 'createOne').mockResolvedValue(newAdmin);
      jest.spyOn(fixture.authService, 'generateEmailVerificationToken').mockResolvedValue('verification-token');
      jest.spyOn(fixture.authService, 'addAuthenticationDetails').mockResolvedValue({ id: 1 } as CredentialRecord);
      jest.spyOn(fixture.emailService, 'sendVerificationEmail').mockRejectedValue(new Error('SMTP timeout'));

      await expect(fixture.service.createOne(dto)).rejects.toBe(rollbackError);

      expect(fixture.usersService.deleteOne).not.toHaveBeenCalled();
    });

    it('throws ForbiddenException when the transactional setup check rejects the replacement', async () => {
      jest
        .spyOn(fixture.usersService, 'releaseFirstTimeSetupAdminIdentifiers')
        .mockRejectedValue(new ForbiddenException('First-time setup is already complete'));

      await expect(fixture.service.createOne(dto)).rejects.toThrow(ForbiddenException);
      expect(fixture.usersService.deleteOne).not.toHaveBeenCalled();
      expect(fixture.usersService.createOne).not.toHaveBeenCalled();
    });

    it('rolls back the replacement when deletion of the existing administrator fails', async () => {
      const deletionError = new Error('Cannot delete administrator');
      jest.spyOn(fixture.usersService, 'releaseFirstTimeSetupAdminIdentifiers').mockResolvedValue(unverifiedAdmin);
      jest.spyOn(fixture.usersService, 'createOne').mockResolvedValue(newAdmin);
      jest.spyOn(fixture.authService, 'generateEmailVerificationToken').mockResolvedValue('verification-token');
      jest.spyOn(fixture.authService, 'addAuthenticationDetails').mockResolvedValue({ id: 1 } as CredentialRecord);
      jest.spyOn(fixture.usersService, 'deleteOne').mockRejectedValue(deletionError);

      await expect(fixture.service.createOne(dto)).rejects.toBe(deletionError);

      expect(fixture.usersService.rollbackFirstTimeSetupAdminReplacement).toHaveBeenCalledWith(
        newAdmin,
        unverifiedAdmin,
      );
      expect(fixture.usersService.recordCreatedUser).not.toHaveBeenCalled();
    });

    it('completes the replacement when it stays after a failed deletion of the existing administrator', async () => {
      jest.spyOn(fixture.usersService, 'releaseFirstTimeSetupAdminIdentifiers').mockResolvedValue(unverifiedAdmin);
      jest.spyOn(fixture.usersService, 'rollbackFirstTimeSetupAdminReplacement').mockResolvedValue(false);
      jest.spyOn(fixture.usersService, 'createOne').mockResolvedValue(newAdmin);
      jest.spyOn(fixture.authService, 'generateEmailVerificationToken').mockResolvedValue('verification-token');
      jest.spyOn(fixture.authService, 'addAuthenticationDetails').mockResolvedValue({ id: 1 } as CredentialRecord);
      jest.spyOn(fixture.usersService, 'deleteOne').mockRejectedValue(new Error('Database unavailable'));

      await expect(fixture.service.createOne(dto)).resolves.toEqual(newAdmin);

      expect(fixture.usersService.recordCreatedUser).toHaveBeenCalledWith(newAdmin);
    });

    it('serializes concurrent overwrite requests and revalidates each request in its transaction', async () => {
      let releaseFirstTransaction!: () => void;
      let signalFirstTransactionStarted!: () => void;
      const firstTransactionStarted = new Promise<void>((resolve) => {
        signalFirstTransactionStarted = resolve;
      });

      jest
        .spyOn(fixture.usersService, 'releaseFirstTimeSetupAdminIdentifiers')
        .mockResolvedValueOnce(unverifiedAdmin)
        .mockRejectedValueOnce(new ForbiddenException('First-time setup is already complete'));
      jest.spyOn(fixture.usersService, 'createOne').mockResolvedValue(newAdmin);
      jest.spyOn(fixture.authService, 'generateEmailVerificationToken').mockResolvedValue('verification-token');
      jest.spyOn(fixture.authService, 'addAuthenticationDetails').mockResolvedValue({ id: 1 } as CredentialRecord);
      jest
        .spyOn(fixture.usersService, 'withTransaction')
        .mockImplementationOnce(async (handler) => {
          signalFirstTransactionStarted();
          await new Promise<void>((resolve) => {
            releaseFirstTransaction = resolve;
          });
          return handler({} as never);
        })
        .mockImplementationOnce(async (handler) => handler({} as never));

      const firstRequest = fixture.service.createOne(dto);
      await firstTransactionStarted;
      const secondRequest = fixture.service.createOne(dto);

      await new Promise(setImmediate);
      expect(fixture.usersService.withTransaction).toHaveBeenCalledTimes(1);

      releaseFirstTransaction();
      const results = await Promise.allSettled([firstRequest, secondRequest]);

      expect(results.filter((result) => result.status === 'fulfilled')).toHaveLength(1);
      expect(results.filter((result) => result.status === 'rejected')).toHaveLength(1);
      expect(fixture.usersService.releaseFirstTimeSetupAdminIdentifiers).toHaveBeenCalledTimes(2);
    });

    it('ignores the overwrite flag when not set (normal create flow)', async () => {
      jest.spyOn(fixture.usersService, 'createOne').mockResolvedValue(newAdmin);
      jest.spyOn(fixture.authService, 'generateEmailVerificationToken').mockResolvedValue('verification-token');
      jest.spyOn(fixture.authService, 'addAuthenticationDetails').mockResolvedValue({
        id: 1,
        userId: newAdmin.id,
        type: AuthenticationType.LOCAL_PASSWORD,
        password: 'hashed',
        user: {} as UserRecord,
      });

      const regularDto: CreateUserDto = {
        username: 'someone',
        email: 'someone@example.com',
        password: 'password123',
        strategy: AuthenticationType.LOCAL_PASSWORD,
      };

      await fixture.service.createOne(regularDto);

      expect(fixture.usersService.deleteOne).not.toHaveBeenCalled();
      expect(fixture.usersService.releaseFirstTimeSetupAdminIdentifiers).not.toHaveBeenCalled();
    });
  });
});
