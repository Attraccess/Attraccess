import { AuthAuditLogger } from './auth-audit.logger';

describe('AuthAuditLogger', () => {
  let logger: AuthAuditLogger;
  let record: jest.Mock;
  let warnSpy: jest.SpyInstance;

  beforeEach(() => {
    record = jest.fn().mockResolvedValue({ status: 'recorded' });
    logger = new AuthAuditLogger({ record } as never);
    warnSpy = jest.spyOn((logger as unknown as { logger: { warn: jest.Mock } }).logger, 'warn');
  });

  it('records a durable login failure and preserves the Fail2ban-compatible security feed', () => {
    logger.log({
      type: 'login',
      outcome: 'invalid_credentials',
      ip: '1.2.3.4',
      userId: 42,
      username: 'alice',
      reason: 'bad_password',
    });

    expect(record).toHaveBeenCalledWith(
      expect.objectContaining({
        domain: 'identity',
        action: 'identity.login',
        actor: expect.objectContaining({ id: 42 }),
        subject: expect.objectContaining({ id: 42 }),
        outcome: 'failed',
        details: { reason: 'invalid_credentials' },
        request: { ipAddress: '1.2.3.4' },
      }),
    );
    expect(warnSpy).toHaveBeenCalledWith(
      expect.stringMatching(
        /^auth\.failed type=login outcome=invalid_credentials ip=1\.2\.3\.4 user_id=42 username=alice auth_method=anonymous api_token_id=- ts=\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z reason=bad_password$/,
      ),
    );
  });

  it('keeps every logged value in one piece, whatever white space or control characters it holds', async () => {
    const username = 'a b\tc\nd\u0085e\u001ff\u0000g\u2028h"i';
    await logger.log({ type: 'login', outcome: 'dependency_failure', ip: '1.2.3.4', username });
    expect(warnSpy).toHaveBeenCalledWith(expect.stringContaining(' username=a_b_c_d_e_f_g_h_i auth_method='));
  });

  it('records successful registration outcomes', () => {
    logger.log({ type: 'register', outcome: 'success', ip: '2.2.2.2' });

    expect(record).toHaveBeenCalledWith(
      expect.objectContaining({
        domain: 'identity',
        action: 'identity.registration',
        outcome: 'succeeded',
        details: {},
      }),
    );
  });

  it.each(['invalid_credentials', 'rate_limited', 'account_locked'] as const)(
    'redacts email identifiers from %s application logs',
    async (outcome) => {
      await logger.log({ type: 'login', outcome, ip: '1.2.3.4', username: 'Alice@Example.com' });
      expect(warnSpy).toHaveBeenCalledWith(expect.stringContaining('username=[redacted]'));
      expect(warnSpy.mock.calls[0][0]).not.toContain('Alice@Example.com');
    },
  );

  it('records SSO account-link failures as identity audit and keeps them in the Fail2ban feed', () => {
    logger.log({ type: 'sso_link_account', outcome: 'invalid_credentials', ip: '1.2.3.4', userId: 7 });

    expect(record).toHaveBeenCalledWith(
      expect.objectContaining({
        domain: 'identity',
        action: 'identity.sso_account_link',
        outcome: 'failed',
        details: { reason: 'invalid_credentials' },
      }),
    );
    expect(warnSpy).toHaveBeenCalledWith(
      expect.stringMatching(/^auth\.failed type=sso_link_account outcome=invalid_credentials ip=1\.2\.3\.4 user_id=7 /),
    );
  });

  it('records verification email resends as their own identity audit action', async () => {
    await logger.log({ type: 'verification_email_resend', outcome: 'success', ip: '2.2.2.2' });
    await logger.log({ type: 'verification_email_resend', outcome: 'rate_limited', ip: '2.2.2.2' });

    expect(record).toHaveBeenNthCalledWith(
      1,
      expect.objectContaining({
        domain: 'identity',
        action: 'identity.verification_email_resent',
        outcome: 'succeeded',
        details: {},
      }),
    );
    expect(record).toHaveBeenNthCalledWith(
      2,
      expect.objectContaining({
        action: 'identity.verification_email_resent',
        outcome: 'failed',
        details: { reason: 'rate_limited' },
        request: { ipAddress: '2.2.2.2' },
      }),
    );
    expect(record).not.toHaveBeenCalledWith(expect.objectContaining({ action: 'identity.password_reset_requested' }));
    expect(warnSpy).toHaveBeenCalledWith(
      expect.stringMatching(/^auth\.failed type=verification_email_resend outcome=rate_limited ip=2\.2\.2\.2 /),
    );
  });

  it('logs SSO provisioning failures without an identity audit entry', () => {
    logger.log({
      type: 'sso_provisioning',
      outcome: 'invalid_credentials',
      ip: '1.2.3.4',
      username: 'provider:OIDC:1',
    });

    expect(record).not.toHaveBeenCalled();
    expect(warnSpy).toHaveBeenCalledWith(
      expect.stringMatching(/^auth\.failed type=sso_provisioning outcome=invalid_credentials ip=1\.2\.3\.4 /),
    );
  });

  it('does not persist unsupported legacy event types', () => {
    logger.log({ type: 'api_token', outcome: 'success', ip: '2.2.2.2', userId: 42 });
    expect(record).not.toHaveBeenCalled();
  });
});
