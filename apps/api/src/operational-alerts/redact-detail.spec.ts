import { MAX_DETAIL_LENGTH, redactDetail } from './redact-detail';

describe('redactDetail', () => {
  it('keeps status codes and standard error codes', () => {
    expect(redactDetail('Token endpoint returned HTTP 401 (invalid_client)')).toBe(
      'Token endpoint returned HTTP 401 (invalid_client)',
    );
    expect(redactDetail('ECONNREFUSED')).toBe('ECONNREFUSED');
    expect(redactDetail(' EAUTH \n ')).toBe('EAUTH');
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
  ])('removes %s', (_name, input, secret) => {
    const result = redactDetail(input) ?? '';
    expect(result).not.toContain(secret);
  });

  it('caps the length', () => {
    const result = redactDetail('E'.repeat(10) + ' word'.repeat(200)) ?? '';
    expect(result.length).toBeLessThanOrEqual(MAX_DETAIL_LENGTH);
    expect(result.endsWith('…')).toBe(true);
  });
});
