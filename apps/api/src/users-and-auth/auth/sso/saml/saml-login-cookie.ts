import { Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import * as crypto from 'crypto';
import { CookieOptions, Request, Response } from 'express';
import { AppConfigType } from '../../../../config/app.config';
import { SAML_LOGIN_LIFETIME_MS, SamlLoginState } from './saml.types';

/**
 * The cookie that binds a SAML sign-in to the browser that started it.
 *
 * The identity provider answers with a cross-site POST, so the cookie is `SameSite=None` (and therefore `Secure`).
 * The `__Host-` prefix makes the browser refuse a copy set by a sibling subdomain or with a Domain, so another site
 * on the same registrable domain cannot plant its own sign-in. One pending sign-in per browser: starting another
 * overwrites it. It is single use: the callback clears it whatever the outcome.
 *
 * Value: base64url(JSON(state)) + "." + HMAC-SHA256(data, AUTH_SESSION_SECRET), like the OIDC state cookie.
 */
@Injectable()
export class SamlLoginCookie {
  static readonly NAME = '__Host-saml-login';
  private static readonly OPTIONS: CookieOptions = { httpOnly: true, secure: true, sameSite: 'none', path: '/' };
  private readonly logger = new Logger(SamlLoginCookie.name);
  private readonly secret: string;

  constructor(configService: ConfigService) {
    this.secret = configService.get<AppConfigType>('app')?.AUTH_SESSION_SECRET ?? '';
    if (!this.secret) {
      this.logger.error('AUTH_SESSION_SECRET is not configured — SAML sign-in cookies use an empty signing key.');
    }
  }

  /** Starts a sign-in: a fresh AuthnRequest ID and RelayState handle, remembered in this browser's cookie. */
  start(response: Response, providerId: number, redirectTo: string): SamlLoginState {
    const state: SamlLoginState = {
      providerId,
      // node-saml's own format: an XML ID must not start with a digit.
      requestId: `_${crypto.randomBytes(20).toString('hex')}`,
      relayState: crypto.randomBytes(32).toString('base64url'),
      redirectTo,
      expiresAt: Date.now() + SAML_LOGIN_LIFETIME_MS,
    };
    response.cookie(SamlLoginCookie.NAME, this.sign(state), {
      ...SamlLoginCookie.OPTIONS,
      maxAge: SAML_LOGIN_LIFETIME_MS,
    });
    return state;
  }

  /**
   * Reads and clears the cookie. Returns the sign-in it names when the signature holds and it has not expired,
   * otherwise null.
   */
  take(request: Request, response: Response): SamlLoginState | null {
    const value = (request.cookies as Record<string, unknown> | undefined)?.[SamlLoginCookie.NAME];
    response.clearCookie(SamlLoginCookie.NAME, SamlLoginCookie.OPTIONS);
    if (typeof value !== 'string' || value.length === 0) {
      this.logger.warn('SAML sign-in cookie missing on callback: not started in this browser, expired or blocked');
      return null;
    }
    const state = this.verify(value);
    if (!state) {
      this.logger.warn('SAML sign-in cookie failed verification');
      return null;
    }
    if (state.expiresAt <= Date.now()) {
      this.logger.warn('SAML sign-in cookie has expired');
      return null;
    }
    return state;
  }

  /**
   * Takes back the cookie {@link start} added to this response, for a start that failed before the identity provider
   * was asked. A sign-in the browser already had pending stays as it was.
   */
  withdraw(response: Response): void {
    const header = response.getHeader('Set-Cookie');
    if (header === undefined) return;
    const others = (Array.isArray(header) ? header : [String(header)]).filter(
      (cookie) => !cookie.startsWith(`${SamlLoginCookie.NAME}=`),
    );
    if (others.length > 0) response.setHeader('Set-Cookie', others);
    else response.removeHeader('Set-Cookie');
  }

  private hmac(data: string): string {
    return crypto.createHmac('sha256', this.secret).update(data).digest('base64url');
  }

  private sign(state: SamlLoginState): string {
    const data = Buffer.from(JSON.stringify(state)).toString('base64url');
    return `${data}.${this.hmac(data)}`;
  }

  private verify(value: string): SamlLoginState | null {
    const dot = value.lastIndexOf('.');
    if (dot === -1) return null;
    const data = value.slice(0, dot);
    const expected = Buffer.from(this.hmac(data));
    const actual = Buffer.from(value.slice(dot + 1));
    if (expected.length !== actual.length || !crypto.timingSafeEqual(expected, actual)) return null;
    try {
      const state = JSON.parse(Buffer.from(data, 'base64url').toString('utf8')) as Partial<SamlLoginState>;
      const valid =
        typeof state.providerId === 'number' &&
        typeof state.requestId === 'string' &&
        typeof state.relayState === 'string' &&
        typeof state.redirectTo === 'string' &&
        typeof state.expiresAt === 'number';
      return valid ? (state as SamlLoginState) : null;
    } catch {
      return null;
    }
  }
}
