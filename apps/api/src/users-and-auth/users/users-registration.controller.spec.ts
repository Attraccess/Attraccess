import { AUTH_RATE_LIMIT_METADATA, AUTH_RATE_LIMIT_OPTIONS_METADATA } from '../rate-limiting/rate-limit.decorator';
import { UsersRegistrationController } from './users-registration.controller';

describe('UsersRegistrationController rate-limit scopes', () => {
  const scopeOf = (method: keyof UsersRegistrationController) =>
    Reflect.getMetadata(AUTH_RATE_LIMIT_METADATA, UsersRegistrationController.prototype[method]);

  it('gives resend-verification-email its own scope, separate from password reset', () => {
    expect(scopeOf('resendVerificationEmail')).toBe('verification_email_resend');
    expect(scopeOf('requestPasswordReset')).toBe('password_reset_request');
  });

  it('rate-limits the unverified email change under its own scope', () => {
    expect(scopeOf('changeUnverifiedEmail')).toBe('unverified_email_change');
  });

  it('gives the resend by password the same quota as the other password check before sign-in', () => {
    expect(scopeOf('resendVerificationEmailByCredentials')).toBe('unverified_email_change');
    expect(
      Reflect.getMetadata(
        AUTH_RATE_LIMIT_OPTIONS_METADATA,
        UsersRegistrationController.prototype.resendVerificationEmailByCredentials,
      ),
    ).toEqual({ clearFailuresOnSuccess: false });
  });

  it('keeps the default options for resend, so a successful resend clears its failures', () => {
    expect(
      Reflect.getMetadata(
        AUTH_RATE_LIMIT_OPTIONS_METADATA,
        UsersRegistrationController.prototype.resendVerificationEmail,
      ),
    ).toEqual({});
  });
});

describe('UsersRegistrationController registration language', () => {
  const createOne = jest.fn().mockResolvedValue({ id: 1, username: 'jane' });
  const controller = new (
    UsersRegistrationController as unknown as new (...args: unknown[]) => UsersRegistrationController
  )({}, { createOne });

  const register = (locale?: string) =>
    controller.createOne(
      { username: 'jane', locale } as never,
      { headers: { 'accept-language': 'en-US,en;q=0.9' }, ip: '203.0.113.10' } as never,
    );

  it.each([
    ['the language of the page', 'de', 'de'],
    ['the browser language without one', undefined, 'en-US'],
  ])('stores %s', async (_label, sent, stored) => {
    await register(sent).catch(() => undefined);
    expect(createOne).toHaveBeenLastCalledWith(expect.anything(), stored, expect.anything());
  });
});
