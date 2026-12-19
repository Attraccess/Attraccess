import { MAX_DETAIL_LENGTH, redactDetail } from './redact-detail';

describe('redactDetail', () => {
  it('keeps status codes and standard error codes', () => {
    expect(redactDetail('Token endpoint returned HTTP 401 (invalid_client)')).toBe(
      'Token endpoint returned HTTP 401 (invalid_client)',
    );
    expect(redactDetail('ECONNREFUSED')).toBe('ECONNREFUSED');
    expect(redactDetail(' EAUTH \n ')).toBe('EAUTH');
    expect(redactDetail('ERR_JWS_SIGNATURE_VERIFICATION_FAILED')).toBe('ERR_JWS_SIGNATURE_VERIFICATION_FAILED');
  });

  it('returns null for nothing', () => {
    expect(redactDetail(undefined)).toBeNull();
    expect(redactDetail(null)).toBeNull();
    expect(redactDetail('   ')).toBeNull();
  });

  it.each([
    ['a bearer token', 'Authorization: Bearer abc.def-ghi_jkl', 'abc.def-ghi_jkl'],
    [
      'a JWT',
      'id token eyJhbGciOiJSUzI1NiJ9.eyJzdWIiOiIxMjM0NTY3ODkwIn0.c2lnbmF0dXJl rejected',
      'eyJhbGciOiJSUzI1NiJ9',
    ],
    ['a client secret', 'client_secret=s3cr3t-value&grant_type=refresh_token', 's3cr3t-value'],
    ['a password', 'login failed: password: hunter2', 'hunter2'],
    ['a JSON password', '"smtpPassword":"hunter2"', 'hunter2'],
    ['a refresh token', 'refresh_token=rt-123456', 'rt-123456'],
    ['an access token', 'access_token: at-987654', 'at-987654'],
    ['a URL with credentials', 'connect to smtp://user:pa55@mail.example.com:587 failed', 'pa55'],
    ['a URL with a query', 'GET https://idp.example.com/userinfo?access_token=xyz failed', 'xyz'],
    ['a raw response body', 'HTTP 400 {"error":"invalid_client","client_secret":"leak"}', 'leak'],
    ['an HTML body', 'HTTP 502 <html><body>proxy secret-page</body></html>', 'secret-page'],
    ['a long opaque key', 'key AKIAIOSFODNN7EXAMPLEAKIAIOSFODNN7EXAMPLE used', 'AKIAIOSFODNN7EXAMPLE'],
    ['credentials without a scheme', 'broker user:hunter2@broker.local:1883 refused', 'hunter2'],
    ['a short secret key', 'pass=abc1 pw: abc2 auth=abc3 sig=abc4 otp=abc5 pin=abc6 Passwort=abc7', 'abc'],
    ['an authorization code in a query', 'callback /cb?code=c0de-1234 rejected', 'c0de-1234'],
    ['a secret named in prose', 'the password is hunter2', 'hunter2'],
    ['a query string without a scheme', 'www.idp.example/cb?state=xyz', 'xyz'],
    ['a cloud access key id', 'AKIAIOSFODNN7EXAMPLE', 'AKIAIOSFODNN7EXAMPLE'],
    ['base64 credentials', 'Authorization dXNlcjpwYXNzd29yZA== rejected', 'dXNlcjpwYXNzd29yZA'],
    ['a 24-character hex key', 'key 0123456789abcdef01234567 rejected', '0123456789abcdef01234567'],
  ])('removes %s', (_name, input, secret) => {
    const result = redactDetail(input) ?? '';
    expect(result).not.toContain(secret);
  });

  it('keeps ordinary error texts readable', () => {
    for (const text of [
      'getaddrinfo ENOTFOUND keycloak:8080',
      'error code: ECONNREFUSED',
      'connect to mqtt-broker-production-01.internal failed',
      '535 Username and Password not accepted',
      'ERR_JWT_EXPIRED',
    ]) {
      expect(redactDetail(text)).toBe(text);
    }
  });

  it('looks at a bounded input only, so a huge detail stays fast', () => {
    const started = Date.now();
    for (const unit of ['a:', 'a', 'a/', 'a?']) redactDetail(unit.repeat(100_000));
    expect(Date.now() - started).toBeLessThan(2_000);
  });

  it('caps the length', () => {
    const result = redactDetail('E'.repeat(10) + ' word'.repeat(200)) ?? '';
    expect(result.length).toBeLessThanOrEqual(MAX_DETAIL_LENGTH);
    expect(result.endsWith('…')).toBe(true);
  });
});
