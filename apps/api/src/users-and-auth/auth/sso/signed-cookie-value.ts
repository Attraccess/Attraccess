import * as crypto from 'crypto';

/**
 * Signs and verifies the value of an SSO state cookie (the OIDC state cookie and the SAML sign-in cookie).
 *
 * Format: base64url(JSON(payload)) + "." + HMAC-SHA256(data, secret), compared in constant time. `verify` returns
 * the parsed JSON only when the signature holds; checking its shape is up to the caller.
 */
export class SignedCookieValue {
  constructor(private readonly secret: string) {}

  sign(payload: unknown): string {
    const data = Buffer.from(JSON.stringify(payload)).toString('base64url');
    return `${data}.${this.hmac(data)}`;
  }

  verify(value: string): unknown {
    const dot = value.lastIndexOf('.');
    if (dot === -1) return null;
    const data = value.slice(0, dot);
    const expected = Buffer.from(this.hmac(data));
    const actual = Buffer.from(value.slice(dot + 1));
    if (expected.length !== actual.length || !crypto.timingSafeEqual(expected, actual)) return null;
    try {
      return JSON.parse(Buffer.from(data, 'base64url').toString('utf8')) as unknown;
    } catch {
      return null;
    }
  }

  private hmac(data: string): string {
    return crypto.createHmac('sha256', this.secret).update(data).digest('base64url');
  }
}
