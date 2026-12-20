import { resyncErrorCode } from './sso-alert-events';

describe('resyncErrorCode (ATT-1164)', () => {
  it('gives the HTTP status and the standard error code of an IdP call', () => {
    expect(
      resyncErrorCode(Object.assign(new Error('x'), { response: { status: 502 }, code: 'ERR_BAD_RESPONSE' })),
    ).toBe('HTTP 502 (ERR_BAD_RESPONSE)');
    expect(
      resyncErrorCode(Object.assign(new Error('connect ECONNREFUSED 10.0.0.1:443'), { code: 'ECONNREFUSED' })),
    ).toBe('ECONNREFUSED');
  });

  it("passes on the resyncer's own status messages", () => {
    expect(resyncErrorCode(new Error('Token endpoint returned HTTP 401 (invalid_client)'))).toBe(
      'Token endpoint returned HTTP 401 (invalid_client)',
    );
    expect(resyncErrorCode(new Error('Userinfo endpoint returned HTTP 503'))).toBe(
      'Userinfo endpoint returned HTTP 503',
    );
  });

  it('never passes on any other error message, only the error name', () => {
    expect(resyncErrorCode(new Error('Token endpoint returned HTTP 400 (<html>secret=abc</html>)'))).toBe('Error');
    expect(resyncErrorCode(new TypeError('Cannot decrypt https://idp.example/?client_secret=s3cr3t'))).toBe(
      'TypeError',
    );
    expect(resyncErrorCode(Object.assign(new Error('x'), { code: 'not a code: s3cr3t' }))).toBe('Error');
    expect(resyncErrorCode(undefined)).toBeUndefined();
  });
});
