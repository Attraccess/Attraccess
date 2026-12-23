import { Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import * as crypto from 'crypto';
import { CookieOptions, Request, Response } from 'express';
import { AppConfigType } from '../../../../config/app.config';
import { SAML_LOGIN_LIFETIME_MS, SamlLoginState } from './saml.types';
import { SignedCookieValue } from '../signed-cookie-value';
import type { SsoIdentityCheckBinding } from '../../identity-check/sso-identity-check-request';

/**
 * The cookie that binds a SAML sign-in to the browser that started it.
 *
 * The identity provider answers with a cross-site POST, so the cookie is `SameSite=None` (and therefore `Secure`).
 * The `__Host-` prefix makes the browser refuse a copy set by a sibling subdomain or with a Domain, so another site
 * on the same registrable domain cannot plant its own sign-in. One pending sign-in per browser: starting another
 * overwrites it. It is single use: the callback clears it whatever the outcome.
 *
 * Value: a {@link SignedCookieValue} keyed with AUTH_SESSION_SECRET, like the OIDC state cookie.
 */
@Injectable()
export class SamlLoginCookie {
  static readonly NAME = '__Host-saml-login';
  private static readonly OPTIONS: CookieOptions = { httpOnly: true, secure: true, sameSite: 'none', path: '/' };
  private readonly logger = new Logger(SamlLoginCookie.name);
  private readonly cookieValue: SignedCookieValue;

  constructor(configService: ConfigService) {
    const secret = configService.get<AppConfigType>('app')?.AUTH_SESSION_SECRET ?? '';
    this.cookieValue = new SignedCookieValue(secret);
    if (!secret) {
      this.logger.error('AUTH_SESSION_SECRET is not configured — SAML sign-in cookies use an empty signing key.');
    }
  }

  /** Starts a sign-in: a fresh AuthnRequest ID and RelayState handle, remembered in this browser's cookie. */
  start(
    response: Response,
    providerId: number,
    redirectTo: string,
    identityCheck?: SsoIdentityCheckBinding,
  ): SamlLoginState {
    const state: SamlLoginState = {
      providerId,
      // node-saml's own format: an XML ID must not start with a digit.
      requestId: `_${crypto.randomBytes(20).toString('hex')}`,
      relayState: crypto.randomBytes(32).toString('base64url'),
      redirectTo,
      expiresAt: Date.now() + SAML_LOGIN_LIFETIME_MS,
      ...(identityCheck ? { identityCheck } : {}),
    };
    response.cookie(SamlLoginCookie.NAME, this.cookieValue.sign(state), {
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
   * was asked. A sign-in the browser already had pending stays as it was. Works only while the headers are unsent,
   * which holds for the passport guard's `handleRequest`.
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

  private verify(value: string): SamlLoginState | null {
    const state = this.cookieValue.verify(value) as Partial<SamlLoginState> | null;
    const valid =
      typeof state === 'object' &&
      state !== null &&
      typeof state.providerId === 'number' &&
      typeof state.requestId === 'string' &&
      typeof state.relayState === 'string' &&
      typeof state.redirectTo === 'string' &&
      typeof state.expiresAt === 'number';
    return valid ? (state as SamlLoginState) : null;
  }
}
