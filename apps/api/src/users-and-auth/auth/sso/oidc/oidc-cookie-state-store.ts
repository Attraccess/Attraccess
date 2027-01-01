import { Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import * as crypto from 'crypto';
import { oneLogLine } from '../one-log-line';
import { SignedCookieValue } from '../signed-cookie-value';
import { Request, Response } from 'express';
import {
  type PendingSsoIdentityCheck,
  type SsoIdentityCheckBinding,
  toSsoIdentityCheckBinding,
} from '../../identity-check/sso-identity-check-request';
import { SettingsService } from '../../../../settings/settings.service';
import { cookieSigningSecret, mainSecretOf } from '../../../../main-secret/main-secret';
/** Request key where redirectTo from OIDC state is attached after callback verification. */
export const SSO_OIDC_REDIRECT_FROM_STATE_REQUEST_KEY = '_ssoOidcRedirectFromState';

/** Type for app state stored in OIDC state parameter. */
export interface OIDCAppState {
  redirectTo?: string;
  /** Set when a signed-in user proves themselves again instead of signing in. */
  identityCheck?: SsoIdentityCheckBinding;
}

/**
 * Resolves redirectTo from OIDC state (preferred) or query fallback.
 * Centralizes the logic used by oidcLoginCallback and AccountLinkingExceptionFilter.
 * Returns only valid non-empty strings to prevent malformed values from entering the redirect flow.
 */
export function getRedirectToFromRequest(
  request: Record<string, unknown>,
  redirectToQuery?: string,
): string | undefined {
  const fromState = request[SSO_OIDC_REDIRECT_FROM_STATE_REQUEST_KEY];
  const candidate = (typeof fromState === 'string' ? fromState : undefined) ?? redirectToQuery;
  return typeof candidate === 'string' && candidate.trim().length > 0 ? candidate : undefined;
}
export const OIDC_STATE_COOKIE_NAME = 'oidc-state';
/** How long (ms) the oidc-state cookie is valid — enough to complete the IdP login flow. */
const OIDC_STATE_COOKIE_MAX_AGE_MS = 10 * 60 * 1000; // 10 minutes

interface OidcStateCtx {
  nonce?: string;
  maxAge?: number;
  /** ISO 8601 string — Date is not JSON-serialisable, so we convert it. */
  issued?: string;
}

interface OidcStateCookiePayload {
  handle: string;
  ctx: OidcStateCtx;
  appState?: unknown;
}

/**
 * A cookie-based StateStore for passport-openidconnect.
 *
 * Replaces the default express-session store for OIDC state (state + nonce).
 * The cookie is set with `SameSite=Lax` because it must be present when the
 * IdP redirects the browser back to the app — a cross-site top-level GET
 * navigation that `SameSite=Strict` would silently block.
 *
 * The cookie value is HMAC-SHA256 signed with a key of the main secret to prevent
 * client-side forgery. It is single-use: cleared immediately on `verify()`.
 *
 * Cookie format:  base64url(JSON(payload)) + "." + HMAC-SHA256(data, secret)
 */
@Injectable()
export class OidcCookieStateStore {
  private readonly logger = new Logger(OidcCookieStateStore.name);
  private readonly cookieValue: SignedCookieValue;

  constructor(
    private readonly settingsService: SettingsService,
    private readonly configService: ConfigService,
  ) {
    this.cookieValue = new SignedCookieValue(cookieSigningSecret(mainSecretOf(this.configService)));
  }

  /**
   * Called before redirecting to the IdP.
   *
   * Generates a random `handle` (sent to the IdP as the `state` query param),
   * stores the OIDC context (nonce, maxAge, issued) in a signed cookie, and
   * calls `cb(null, handle)`.
   *
   * Implements the `StateStore#store(req, ctx, appState, meta, cb)` interface
   * from passport-openidconnect.
   */
  store(
    req: Request,
    ctx: { nonce?: string; maxAge?: number; issued?: string | Date },
    appState: unknown,
    _meta: unknown,
    cb: (err: Error | null, handle: string) => void,
  ): void {
    const handle = crypto.randomBytes(18).toString('base64url');

    const payload: OidcStateCookiePayload = {
      handle,
      ctx: {
        nonce: ctx.nonce,
        maxAge: ctx.maxAge,
        issued: ctx.issued instanceof Date ? ctx.issued.toISOString() : ctx.issued,
      },
      appState,
    };

    this.settingsService
      .getUrl()
      .then((url) => {
        const secure = url?.startsWith('https://') ?? false;
        const res = (req as Request & { res: Response }).res;

        res.cookie(OIDC_STATE_COOKIE_NAME, this.cookieValue.sign(payload), {
          httpOnly: true,
          secure,
          sameSite: 'lax', // always lax — must survive the IdP cross-site redirect
          maxAge: OIDC_STATE_COOKIE_MAX_AGE_MS,
          path: '/',
        });

        cb(null, handle);
      })
      .catch((err: Error) => cb(err, ''));
  }

  /**
   * The app state of the sign-in a callback answers, from the signed state cookie; null when the cookie is missing or
   * belongs to another sign-in. Needed without {@link verify}: passport skips the state when the provider reports an
   * error, and the guards may refuse the callback before it.
   */
  answeredAppState(req: Request): OIDCAppState | null {
    const cookie = (req.cookies as Record<string, unknown> | undefined)?.[OIDC_STATE_COOKIE_NAME];
    const payload = typeof cookie === 'string' ? (this.cookieValue.verify(cookie) as OidcStateCookiePayload) : null;
    if (!payload || payload.handle !== req.query.state) return null;
    return (payload.appState as OIDCAppState | undefined) ?? {};
  }

  /** The identity check a callback answers (see {@link answeredAppState}); null for a normal sign-in. */
  takeIdentityCheck(req: Request, res: Response): PendingSsoIdentityCheck | null {
    const appState = this.answeredAppState(req);
    const binding = toSsoIdentityCheckBinding(appState?.identityCheck);
    if (!binding) return null;
    this.clear(res);
    return { ...binding, redirectTo: appState?.redirectTo };
  }

  /** Forgets the sign-in: the cookie is single use. */
  clear(res: Response): void {
    res.clearCookie(OIDC_STATE_COOKIE_NAME, { path: '/' });
  }

  /**
   * Called on the IdP callback.
   *
   * Reads and immediately clears the oidc-state cookie (single-use), verifies
   * the HMAC, and checks that the handle matches the `state` param returned by
   * the IdP. On success calls `cb(null, ctx, appState)`; on any failure calls
   * `cb(null, false, { message })` so passport can return a proper 401.
   *
   * Implements the `StateStore#verify(req, handle, cb)` interface from
   * passport-openidconnect.
   */
  verify(req: Request, handle: string, cb: (err: Error | null, ctx: unknown, appState?: unknown) => void): void {
    const cookieValue = (req.cookies as Record<string, string | undefined>)[OIDC_STATE_COOKIE_NAME];

    // Single-use: clear regardless of success or failure
    const res = (req as Request & { res: Response }).res;
    res.clearCookie(OIDC_STATE_COOKIE_NAME, { path: '/' });

    if (!cookieValue) {
      this.logger.warn('OIDC state cookie missing on callback — cookie may be blocked or login expired');
      return cb(null, false as unknown as null, {
        message: 'OIDC state cookie is missing. The login session may have expired or cookies are being blocked.',
      });
    }

    const payload = this.cookieValue.verify(cookieValue) as OidcStateCookiePayload | null;
    if (!payload) {
      this.logger.warn('OIDC state cookie HMAC verification failed — possible tampering or key rotation');
      return cb(null, false as unknown as null, {
        message: 'OIDC state cookie is invalid or has been tampered with.',
      });
    }

    if (payload.handle !== handle) {
      this.logger.warn(`OIDC state handle mismatch: cookie=${payload.handle}, IdP returned=${oneLogLine(handle)}`);
      return cb(null, false as unknown as null, {
        message: 'OIDC state parameter mismatch.',
      });
    }

    const ctx: { nonce?: string; maxAge?: number; issued?: Date } = {
      nonce: payload.ctx.nonce,
      maxAge: payload.ctx.maxAge,
      issued: payload.ctx.issued ? new Date(payload.ctx.issued) : undefined,
    };

    if (payload.appState && typeof payload.appState === 'object' && 'redirectTo' in (payload.appState as object)) {
      (req as unknown as Record<string, unknown>)[SSO_OIDC_REDIRECT_FROM_STATE_REQUEST_KEY] = (
        payload.appState as { redirectTo?: string }
      ).redirectTo;
    }

    cb(null, ctx, payload.appState);
  }
}
