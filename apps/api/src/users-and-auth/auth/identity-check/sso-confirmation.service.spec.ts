import { SSOProviderType } from '@attraccess/application-models';
import { ForbiddenException, Logger } from '@nestjs/common';
import { AUTH_COOKIE_NAME } from '../../../common/services/cookie-config.service';
import { InMemoryEphemeralState } from './ephemeral-state.test-fixture';
import { SSO_CONFIRMATION_TTL_MS, SsoConfirmationService } from './sso-confirmation.service';

describe('SsoConfirmationService', () => {
  const APP = 'https://app.example';
  const identity = { providerType: SSOProviderType.OIDC, providerId: 1, subject: 'person' };
  const check = { userId: 7, sessionId: 'session-1', redirectTo: `${APP}/account?section=profile`, identity };
  const sessions = { authenticateSession: jest.fn() };
  const auth = { findSSOAuthenticationDetail: jest.fn(), validateAuthenticationDetails: jest.fn() };
  const approvedOrigins = { isApproved: jest.fn() };
  const settings = { getUrl: jest.fn() };
  const audit = { record: jest.fn() };
  const request = (cookies = {}) => ({ cookies, headers: {}, protocol: 'https' }) as never;
  let state: InMemoryEphemeralState;
  let service: SsoConfirmationService;

  beforeEach(() => {
    jest.resetAllMocks();
    jest.spyOn(Logger.prototype, 'warn').mockImplementation(() => undefined);
    state = new InMemoryEphemeralState();
    sessions.authenticateSession.mockResolvedValue({
      user: { id: 7, isDisabled: false },
      session: { id: 'session-1' },
    });
    auth.findSSOAuthenticationDetail.mockResolvedValue({ providerType: SSOProviderType.OIDC, providerId: 1 });
    auth.validateAuthenticationDetails.mockResolvedValue(true);
    approvedOrigins.isApproved.mockImplementation(async (origin: string) => origin === APP);
    settings.getUrl.mockResolvedValue(`${APP}/`);
    service = new SsoConfirmationService(
      sessions as never,
      auth as never,
      state as never,
      approvedOrigins as never,
      settings as never,
      audit as never,
    );
  });
  afterEach(() => {
    jest.useRealTimers();
    jest.restoreAllMocks();
  });

  const finish = async (answered: Partial<typeof check> = {}) => {
    const response = { redirect: jest.fn() };
    await service.finish({ ...check, ...answered }, request(), response as never);
    return response.redirect.mock.calls[0][0] as string;
  };

  describe('starting', () => {
    const begin = (type = SSOProviderType.OIDC, id = 1, cookies: object = { [AUTH_COOKIE_NAME]: 'token' }) =>
      service.begin(request(cookies), type, id);

    it('binds the round trip to the user and session of the cookie', async () => {
      await expect(begin()).resolves.toEqual({ userId: 7, sessionId: 'session-1' });
      expect(sessions.authenticateSession).toHaveBeenCalledWith('token');
    });

    it('needs a signed-in, enabled user', async () => {
      await expect(begin(SSOProviderType.OIDC, 1, {})).rejects.toThrow('SsoConfirmationNotSignedIn');
      sessions.authenticateSession.mockResolvedValueOnce(null);
      await expect(begin()).rejects.toThrow('SsoConfirmationNotSignedIn');
      sessions.authenticateSession.mockResolvedValueOnce({ user: { id: 7, isDisabled: true }, session: { id: 's' } });
      await expect(begin()).rejects.toThrow('SsoConfirmationNotSignedIn');
    });

    it('starts only at the provider the account is linked to', async () => {
      await expect(begin(SSOProviderType.OIDC, 2)).rejects.toThrow('SsoConfirmationMismatch');
      await expect(begin(SSOProviderType.SAML, 1)).rejects.toThrow('SsoConfirmationMismatch');
      auth.findSSOAuthenticationDetail.mockResolvedValue(null);
      await expect(begin()).rejects.toThrow('SsoConfirmationMismatch');
    });
  });

  it('keeps a confirmation for one user and session, for one use', async () => {
    await expect(finish()).resolves.toBe(`${APP}/account?section=profile&identityCheck=confirmed`);

    await expect(service.isConfirmed(7, 'session-1')).resolves.toBe(true);
    for (const [userId, sessionId] of [
      [7, 'session-2'],
      [8, 'session-1'],
    ] as const) {
      await expect(service.isConfirmed(userId, sessionId)).resolves.toBe(false);
      await expect(service.consume(userId, sessionId)).resolves.toBe(false);
    }
    await expect(service.consume(7, 'session-1')).resolves.toBe(true);
    await expect(service.consume(7, 'session-1')).resolves.toBe(false);
    expect(audit.record).not.toHaveBeenCalled();
  });

  it('expires after ten minutes, counted from the last confirmation', async () => {
    const start = Date.now();
    jest.useFakeTimers({ now: start });
    await finish();
    jest.setSystemTime(start + SSO_CONFIRMATION_TTL_MS - 1000);
    await finish();
    jest.setSystemTime(start + SSO_CONFIRMATION_TTL_MS + 1000);
    await expect(service.isConfirmed(7, 'session-1')).resolves.toBe(true);
    jest.setSystemTime(start + 2 * SSO_CONFIRMATION_TTL_MS);
    await expect(service.isConfirmed(7, 'session-1')).resolves.toBe(false);
    await expect(service.consume(7, 'session-1')).resolves.toBe(false);
  });

  it.each([identity, undefined])('refuses an answer that is not the own identity (%p)', async (answered) => {
    auth.validateAuthenticationDetails.mockResolvedValue(false);
    await expect(finish({ identity: answered })).resolves.toBe(
      `${APP}/account?section=profile&identityCheck=SsoConfirmationMismatch`,
    );
    await expect(service.isConfirmed(7, 'session-1')).resolves.toBe(false);
    expect(audit.record).toHaveBeenCalledTimes(1);
    expect(audit.record.mock.calls[0][0]).toMatchObject({
      action: 'identity.identity_check',
      outcome: 'failed',
      details: { method: 'sso', reason: 'sso_mismatch' },
    });
    expect(JSON.stringify(audit.record.mock.calls)).not.toContain('person');
  });

  it('records a round trip that brought no identity and returns with the refusal', async () => {
    const response = { redirect: jest.fn() };
    await service.fail({ ...check, identity: undefined }, request(), response as never);
    expect(response.redirect).toHaveBeenCalledWith(
      `${APP}/account?section=profile&identityCheck=SsoConfirmationFailed`,
    );
    await expect(service.isConfirmed(7, 'session-1')).resolves.toBe(false);
    expect(audit.record.mock.calls).toEqual([
      [
        expect.objectContaining({
          action: 'identity.identity_check',
          outcome: 'failed',
          subject: { type: 'identity.user', id: 7 },
          details: { method: 'sso', reason: 'sso_failed' },
        }),
      ],
    ]);
  });

  it('returns to the account page instead of a foreign website', async () => {
    await expect(finish({ redirectTo: 'https://other.example/account' })).resolves.toBe(
      `${APP}/account?identityCheck=confirmed`,
    );
  });

  it('refuses when there is no page to return to', async () => {
    settings.getUrl.mockResolvedValue(null);
    approvedOrigins.isApproved.mockResolvedValue(false);
    await expect(
      service.returnToAccount(check, request(), { redirect: jest.fn() } as never, 'SsoConfirmationFailed'),
    ).rejects.toThrow(ForbiddenException);
  });
});
