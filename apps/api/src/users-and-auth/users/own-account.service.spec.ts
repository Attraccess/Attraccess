import { ForbiddenException } from '@nestjs/common';
import { OwnAccountService } from './own-account.service';

describe('OwnAccountService', () => {
  const caller = {
    userId: 7,
    sessionId: 'session-1',
    requestOrigin: undefined,
    origin: { actor: { id: 7, authenticationMethod: 'session' as const }, request: {} },
  };
  const user = { id: 7, email: 'next@example.com' };
  const actor = { id: 7, effectivePermissions: new Set(['users.update']) } as never;
  const users = { findOne: jest.fn(), changeEmail: jest.fn() };
  const passwords = { changeOwnPassword: jest.fn(), notifyOwnPasswordChanged: jest.fn() };
  const passwordCheck = { run: jest.fn() };
  const identityCheck = { assertConfirmed: jest.fn() };
  const audit = { record: jest.fn() };
  const service = new OwnAccountService(
    users as never,
    passwords as never,
    passwordCheck as never,
    identityCheck as never,
    audit as never,
  );
  const passwordBody = { currentPassword: 'old-secret', password: 'new-secret' };

  beforeEach(() => {
    jest.resetAllMocks();
    passwordCheck.run.mockImplementation((_id, _proof, _origin, change) => change(user));
    passwords.changeOwnPassword.mockImplementation(async (_user, _password, { onReplaced }) => onReplaced());
    users.findOne.mockResolvedValue({ id: 7, email: 'before@example.com' });
    users.changeEmail.mockResolvedValue(user);
  });

  it('changes the password behind the password check, keeps this session and audits the field only', async () => {
    await service.changePassword(caller, passwordBody);
    expect(passwordCheck.run).toHaveBeenCalledWith(7, passwordBody, caller.origin, expect.any(Function));
    expect(passwords.changeOwnPassword).toHaveBeenCalledWith(
      user,
      'new-secret',
      expect.objectContaining({ keepSessionId: 'session-1' }),
    );
    expect(audit.record).toHaveBeenCalledTimes(1);
    expect(audit.record).toHaveBeenCalledWith(
      expect.objectContaining({ action: 'identity.user_updated', details: { field: 'password' } }),
    );
    expect(JSON.stringify(audit.record.mock.calls)).not.toContain('secret');
  });

  it('sends the notice only after the password check released the account', async () => {
    let released = false;
    passwordCheck.run.mockImplementation(async (_id, _proof, _origin, change) => {
      const result = await change(user);
      expect(passwords.notifyOwnPasswordChanged).not.toHaveBeenCalled();
      released = true;
      return result;
    });
    passwords.notifyOwnPasswordChanged.mockImplementation(() => expect(released).toBe(true));
    await service.changePassword(caller, passwordBody);
    expect(passwords.notifyOwnPasswordChanged).toHaveBeenCalledWith(user);
  });

  it('audits a replaced password even when ending the other sessions fails', async () => {
    passwords.changeOwnPassword.mockImplementation(async (_user, _password, { onReplaced }) => {
      await onReplaced();
      throw new Error('store down');
    });
    await expect(service.changePassword(caller, passwordBody)).rejects.toThrow('store down');
    expect(audit.record).toHaveBeenCalledTimes(1);
    expect(passwords.notifyOwnPasswordChanged).not.toHaveBeenCalled();
  });

  it('changes the email after the identity check and audits the field only', async () => {
    const check = { method: 'password' } as never;
    await expect(service.changeEmail(caller, { email: 'next@example.com', identityCheck: check }, actor)).resolves.toBe(
      user,
    );
    expect(users.changeEmail).toHaveBeenCalledWith(7, 'next@example.com', actor);
    expect(identityCheck.assertConfirmed).toHaveBeenCalledWith(caller, check);
    expect(audit.record).toHaveBeenCalledWith(
      expect.objectContaining({ action: 'identity.user_updated', details: { field: 'email' } }),
    );
    expect(JSON.stringify(audit.record.mock.calls)).not.toContain('next@example.com');
  });

  it('audits nothing when the address stays the same', async () => {
    users.findOne.mockResolvedValue(user);
    await expect(service.changeEmail(caller, { email: 'next@example.com' }, actor)).resolves.toBe(user);
    expect(audit.record).not.toHaveBeenCalled();
  });

  it('changes and audits nothing when the check refuses', async () => {
    const refusal = new ForbiddenException('CurrentPasswordInvalid');
    passwordCheck.run.mockRejectedValue(refusal);
    identityCheck.assertConfirmed.mockRejectedValue(refusal);
    await expect(service.changePassword(caller, passwordBody)).rejects.toBe(refusal);
    await expect(service.changeEmail(caller, { email: 'next@example.com' }, actor)).rejects.toBe(refusal);
    expect(passwords.changeOwnPassword).not.toHaveBeenCalled();
    expect(users.changeEmail).not.toHaveBeenCalled();
    expect(audit.record).not.toHaveBeenCalled();
  });
});
