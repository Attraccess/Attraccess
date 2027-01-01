import { ForbiddenException } from '@nestjs/common';
import { UserAdministrationService } from './user-administration.service';

describe('UserAdministrationService', () => {
  const origin = { actor: { id: 1, authenticationMethod: 'session' }, request: undefined } as never;

  it('changes a name and audits it as an update of the field name', async () => {
    const updated = { id: 7, firstName: 'Ada', lastName: null };
    const usersService = { changeName: jest.fn().mockResolvedValue(updated) };
    const audit = { record: jest.fn().mockResolvedValue(undefined) };
    const service = new UserAdministrationService(
      usersService as never,
      {} as never,
      audit as never,
      {} as never,
      {} as never,
      {} as never,
    );

    await expect(service.changeName(7, { firstName: 'Ada', lastName: null }, origin)).resolves.toBe(updated);

    expect(usersService.changeName).toHaveBeenCalledWith(7, { firstName: 'Ada', lastName: null });
    expect(audit.record).toHaveBeenCalledWith(
      expect.objectContaining({
        domain: 'identity',
        action: 'identity.user_updated',
        subject: { type: 'identity.user', id: 7 },
        details: { field: 'name' },
      }),
    );
  });

  it('does not audit a refused change', async () => {
    const usersService = { changeName: jest.fn().mockRejectedValue(new Error('SSO_NAME_CHANGE_FORBIDDEN')) };
    const audit = { record: jest.fn() };
    const service = new UserAdministrationService(
      usersService as never,
      {} as never,
      audit as never,
      {} as never,
      {} as never,
      {} as never,
    );

    await expect(service.changeName(7, { firstName: 'Ada', lastName: null }, origin)).rejects.toThrow(
      'SSO_NAME_CHANGE_FORBIDDEN',
    );
    expect(audit.record).not.toHaveBeenCalled();
  });

  describe('setDisabled', () => {
    function setup(result: { user: { id: number; isDisabled: boolean }; changed: boolean }) {
      const usersService = { setDisabled: jest.fn().mockResolvedValue(result) };
      const audit = { record: jest.fn().mockResolvedValue(undefined) };
      const sessions = { revokeAllUserSessions: jest.fn().mockResolvedValue(undefined) };
      const service = new UserAdministrationService(
        usersService as never,
        {} as never,
        audit as never,
        sessions as never,
        {} as never,
        {} as never,
      );
      return { service, usersService, audit, sessions };
    }

    it('disables a user, ends all of their sessions and audits user_disabled', async () => {
      const { service, usersService, audit, sessions } = setup({ user: { id: 7, isDisabled: true }, changed: true });

      await expect(service.setDisabled(7, true, { id: 1 }, origin)).resolves.toEqual({ id: 7, isDisabled: true });

      expect(usersService.setDisabled).toHaveBeenCalledWith(7, true);
      expect(sessions.revokeAllUserSessions).toHaveBeenCalledWith(7);
      expect(audit.record).toHaveBeenCalledWith(
        expect.objectContaining({
          action: 'identity.user_disabled',
          subject: { type: 'identity.user', id: 7 },
          details: {},
        }),
      );
    });

    it('enables a user without touching sessions and audits user_enabled', async () => {
      const { service, audit, sessions } = setup({ user: { id: 7, isDisabled: false }, changed: true });

      await service.setDisabled(7, false, { id: 1 }, origin);

      expect(sessions.revokeAllUserSessions).not.toHaveBeenCalled();
      expect(audit.record).toHaveBeenCalledWith(expect.objectContaining({ action: 'identity.user_enabled' }));
    });

    it('records nothing when the user already had the state', async () => {
      const { service, audit, sessions } = setup({ user: { id: 7, isDisabled: false }, changed: false });

      await expect(service.setDisabled(7, false, { id: 1 }, origin)).resolves.toEqual({ id: 7, isDisabled: false });

      expect(sessions.revokeAllUserSessions).not.toHaveBeenCalled();
      expect(audit.record).not.toHaveBeenCalled();
    });

    it('ends the sessions again but records nothing when an already disabled user is disabled again', async () => {
      const { service, audit, sessions } = setup({ user: { id: 7, isDisabled: true }, changed: false });

      await expect(service.setDisabled(7, true, { id: 1 }, origin)).resolves.toEqual({ id: 7, isDisabled: true });

      // A retry after a failed revocation still ends the sessions.
      expect(sessions.revokeAllUserSessions).toHaveBeenCalledWith(7);
      expect(audit.record).not.toHaveBeenCalled();
    });

    it('keeps the audit record when ending the sessions fails after the change was saved', async () => {
      const { service, audit, sessions } = setup({ user: { id: 7, isDisabled: true }, changed: true });
      sessions.revokeAllUserSessions.mockRejectedValue(new Error('session store unavailable'));

      await expect(service.setDisabled(7, true, { id: 1 }, origin)).rejects.toThrow('session store unavailable');
      expect(audit.record).toHaveBeenCalledWith(expect.objectContaining({ action: 'identity.user_disabled' }));
    });

    it('refuses to disable your own account with CannotDisableOwnAccount', async () => {
      const { service, usersService } = setup({ user: { id: 1, isDisabled: true }, changed: true });

      await expect(service.setDisabled(1, true, { id: 1 }, origin)).rejects.toMatchObject({
        status: 400,
        message: 'CannotDisableOwnAccount',
      });
      expect(usersService.setDisabled).not.toHaveBeenCalled();
    });

    it('does not end sessions or audit when the change is refused', async () => {
      const { service, usersService, audit, sessions } = setup({ user: { id: 7, isDisabled: true }, changed: true });
      usersService.setDisabled.mockRejectedValue(new Error('Cannot disable the last administrator'));

      await expect(service.setDisabled(7, true, { id: 1 }, origin)).rejects.toThrow('last administrator');
      expect(sessions.revokeAllUserSessions).not.toHaveBeenCalled();
      expect(audit.record).not.toHaveBeenCalled();
    });
  });

  describe('sessions of a deleted account', () => {
    function setup(deletedId: number | null = 7) {
      const usersService = { deleteOne: jest.fn(), confirmSelfDeletion: jest.fn().mockResolvedValue(deletedId) };
      const sessions = { removeSessionsOfDeletedUser: jest.fn() };
      const service = new UserAdministrationService(
        usersService as never,
        {} as never,
        { record: jest.fn() } as never,
        sessions as never,
        { assertMayControlAccount: jest.fn() } as never,
        {} as never,
      );
      return { service, sessions, usersService };
    }

    it('are removed when an administrator deletes it', async () => {
      const { service, sessions, usersService } = setup();
      await service.deleteUser(7, { id: 1 } as never, origin);
      expect(usersService.deleteOne).toHaveBeenCalledWith(7);
      expect(sessions.removeSessionsOfDeletedUser).toHaveBeenCalledWith(7);
    });

    it('are removed when its owner confirms the deletion, not on a second click', async () => {
      const first = setup();
      await expect(first.service.confirmSelfDeletion('a@example.test', 'tok')).resolves.toEqual({
        alreadyDeleted: false,
      });
      expect(first.usersService.confirmSelfDeletion).toHaveBeenCalledWith('a@example.test', 'tok');
      expect(first.sessions.removeSessionsOfDeletedUser).toHaveBeenCalledWith(7);

      const second = setup(null);
      // The page behind the link tells a used link by this answer.
      await expect(second.service.confirmSelfDeletion('a@example.test', 'tok')).resolves.toEqual({
        alreadyDeleted: true,
      });
      expect(second.sessions.removeSessionsOfDeletedUser).not.toHaveBeenCalled();
    });
  });

  describe('accounts with more permissions than the actor', () => {
    const actor = { id: 1, authenticationMethod: 'session' } as never;

    function setup() {
      const usersService = {
        deleteOne: jest.fn(),
        changeEmail: jest.fn().mockResolvedValue({ id: 7 }),
        findOne: jest.fn().mockResolvedValue({ id: 7 }),
      };
      const bruteForce = { unlockAccount: jest.fn().mockResolvedValue(undefined) };
      const passwords = {
        setUserPassword: jest.fn(async (_id: number, _body: object, onReplaced: () => Promise<void>) => onReplaced()),
      };
      const audit = { record: jest.fn().mockResolvedValue(undefined) };
      const rbac = { assertMayControlAccount: jest.fn().mockResolvedValue(undefined) };
      const service = new UserAdministrationService(
        usersService as never,
        passwords as never,
        audit as never,
        { removeSessionsOfDeletedUser: jest.fn() } as never,
        rbac as never,
        bruteForce as never,
      );
      const changes = {
        delete: () => service.deleteUser(7, actor, origin),
        password: () => service.setPassword(7, { password: 'next' }, actor, origin),
        email: () => service.changeEmail(7, 'next@example.com', actor, origin),
        unlock: () => service.unlock(7, actor, origin),
      };
      const writes = [
        usersService.deleteOne,
        usersService.changeEmail,
        passwords.setUserPassword,
        bruteForce.unlockAccount,
      ];
      return { changes, writes, audit, rbac, passwords };
    }

    it.each(['delete', 'password', 'email', 'unlock'] as const)(
      'refuses %s without writing or auditing',
      async (change) => {
        const { changes, writes, audit, rbac } = setup();
        rbac.assertMayControlAccount.mockRejectedValue(new ForbiddenException('UserPermissionsExceedYourOwn'));

        await expect(changes[change]()).rejects.toThrow('UserPermissionsExceedYourOwn');

        expect(rbac.assertMayControlAccount).toHaveBeenCalledWith(actor, 7);
        for (const write of writes) expect(write).not.toHaveBeenCalled();
        expect(audit.record).not.toHaveBeenCalled();
      },
    );

    it('audits a replaced password even when the request fails afterwards', async () => {
      const { changes, audit, passwords } = setup();
      passwords.setUserPassword.mockImplementation(async (_id, _body, onReplaced) => {
        await onReplaced();
        throw new Error('SMTP down');
      });
      await expect(changes.password()).rejects.toThrow('SMTP down');
      expect(audit.record).toHaveBeenCalledTimes(1);
    });

    it.each(['delete', 'password', 'email', 'unlock'] as const)('performs and audits an allowed %s', async (change) => {
      const { changes, writes, audit } = setup();
      await changes[change]();
      expect(writes.filter((write) => write.mock.calls.length > 0)).toHaveLength(1);
      expect(audit.record).toHaveBeenCalledTimes(1);
    });
  });
});
