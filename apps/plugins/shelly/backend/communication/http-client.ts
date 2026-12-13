// HTTP transport for talking to Shelly devices. Shared by every service that
// calls a device (info/auth, firmware, ...) so the credential handling lives in
// exactly one place.
//
// Shellies answer an unauthenticated request with 401 + a WWW-Authenticate
// challenge: Gen1 uses Basic, Gen2+ uses Digest (SHA-256). We therefore always
// try unauthenticated first and only replay the request with an Authorization
// header when the device asks for one.
import { createHash, randomBytes } from 'crypto';
import { Injectable } from '@nestjs/common';
import { validateShellyUrl } from './address';

const REQUEST_TIMEOUT_MS = 8000;

export interface DeviceCredentials {
  username?: string;
  currentPassword?: string;
}

/**
 * Credentials plus the generation of the device they are meant for. With a generation, the password is only sent in
 * that generation's scheme (Gen1 Basic, Gen2+ Digest): a Gen2+ device must never get it in a readable Basic header,
 * whatever answers on its address.
 */
export type DeviceAuth = DeviceCredentials & { generation?: number };

/**
 * The device answered 401. `credentialsSent` tells a rejected password apart from a device that wants one and got
 * none.
 */
export class ShellyUnauthorizedError extends Error {
  constructor(
    url: string,
    readonly credentialsSent: boolean,
  ) {
    super(
      credentialsSent
        ? `Shelly request ${redactUrl(url)} failed: the device rejected the admin password (HTTP 401)`
        : `Shelly request ${redactUrl(url)} failed: the device requires an admin password (HTTP 401)`,
    );
    this.name = 'ShellyUnauthorizedError';
  }
}

/** The connection was never made, so the request cannot have reached the device. */
const NOT_SENT = new Set([
  'ECONNREFUSED',
  'EHOSTUNREACH',
  'EHOSTDOWN',
  'ENETUNREACH',
  'ENETDOWN',
  'EADDRNOTAVAIL',
  'UND_ERR_CONNECT_TIMEOUT',
]);

/** The device answered with an HTTP error other than 401 (an unknown component, a refused call, …). */
export class ShellyHttpStatusError extends Error {
  constructor(
    url: string,
    readonly status: number,
  ) {
    super(`Shelly request ${redactUrl(url)} failed: HTTP ${status}`);
    this.name = 'ShellyHttpStatusError';
  }
}

/** Per-call transport options. */
export interface ShellyRequestOptions {
  /** How long to wait for the device; the shared default otherwise. */
  timeoutMs?: number;
}

/** A JSON reply and whether the device asked for (and accepted) credentials to give it. */
export interface ShellyJsonResponse {
  json: unknown;
  authenticated: boolean;
}

@Injectable()
export class ShellyHttpClient {
  async getJson(url: string, credentials: DeviceAuth, options: ShellyRequestOptions = {}): Promise<unknown> {
    return (await this.request(url, { method: 'GET', credentials, timeoutMs: options.timeoutMs })).json;
  }

  async postJson(url: string, body: unknown, credentials: DeviceAuth): Promise<unknown> {
    return (await this.request(url, { method: 'POST', body, credentials })).json;
  }

  /** GET that also reports whether the device challenged and accepted the credentials. */
  getJsonWithAuthInfo(url: string, credentials: DeviceAuth): Promise<ShellyJsonResponse> {
    return this.request(url, { method: 'GET', credentials });
  }

  private async request(
    url: string,
    options: { method: 'GET' | 'POST'; body?: unknown; credentials: DeviceAuth; timeoutMs?: number },
  ): Promise<ShellyJsonResponse> {
    validateShellyUrl(url);
    const requestOptions = this.buildFetchOptions(options.method, options.body, options.timeoutMs);
    let response = await send(url, requestOptions);
    const authenticated = response.status === 401 && !!options.credentials.currentPassword;

    if (authenticated) {
      response = await send(url, {
        ...requestOptions,
        headers: {
          ...asHeaderRecord(requestOptions.headers),
          ...this.buildAuthHeader(response, url, options.method, options.credentials),
        },
      });
    }

    if (response.status === 401) {
      throw new ShellyUnauthorizedError(url, authenticated);
    }
    if (!response.ok) {
      // Without the query string: a Gen1 password change carries the new password there.
      throw new ShellyHttpStatusError(url, response.status);
    }
    return { json: await readJson(url, response), authenticated };
  }

  private buildFetchOptions(method: 'GET' | 'POST', body: unknown, timeoutMs = REQUEST_TIMEOUT_MS): RequestInit {
    const headers: Record<string, string> = { Accept: 'application/json' };
    if (body !== undefined) {
      headers['Content-Type'] = 'application/json';
    }
    return {
      method,
      redirect: 'error',
      signal: AbortSignal.timeout(timeoutMs),
      headers,
      body: body === undefined ? undefined : JSON.stringify(body),
    };
  }

  private buildAuthHeader(
    response: Response,
    url: string,
    method: string,
    credentials: DeviceAuth,
  ): Record<string, string> {
    const username = credentials.username?.trim() || 'admin';
    const password = credentials.currentPassword ?? '';
    const challenge = response.headers.get('www-authenticate') ?? response.headers.get('WWW-Authenticate') ?? '';
    const scheme = challenge.toLowerCase().startsWith('basic ') ? 'basic' : 'digest';
    if (credentials.generation !== undefined && scheme !== (credentials.generation === 1 ? 'basic' : 'digest')) {
      // Checked before anything is sent: the password does not go out in a scheme its device never asks for.
      throw new Error(`Unexpected Shelly authentication challenge for a Gen${credentials.generation} device`);
    }
    if (scheme === 'basic') {
      return { Authorization: `Basic ${Buffer.from(`${username}:${password}`).toString('base64')}` };
    }
    if (!challenge.toLowerCase().startsWith('digest ')) throw new Error('Unsupported Shelly authentication challenge');
    return { Authorization: buildDigestAuthorization(challenge, url, method, username, password) };
  }
}

/**
 * The device could not be reached at all (no answer, connection refused or reset, timeout). `timedOut` marks a request
 * that got no answer in time. It may have reached the device and been acted on, so callers treat it as an unconfirmed
 * command (like the core HTTP node does), not as one that never went out. `sent` is false only when it certainly never
 * left.
 */
export class ShellyNetworkError extends Error {
  readonly timedOut: boolean;
  readonly sent: boolean;

  constructor(message: string, options?: { cause?: unknown; timedOut?: boolean; sent?: boolean }) {
    super(message, options);
    this.name = 'ShellyNetworkError';
    this.timedOut = options?.timedOut ?? false;
    this.sent = options?.sent ?? true;
  }
}

/** A DOMException, which is not always an Error instance. */
function isTimeout(err: unknown): boolean {
  const name = (err as { name?: unknown } | null)?.name;
  return name === 'TimeoutError' || name === 'AbortError';
}

/** The reply body; a timeout while it arrives is the same network failure as one before the headers. */
async function readJson(url: string, response: Response): Promise<unknown> {
  try {
    return await response.json();
  } catch (err) {
    if (!isTimeout(err)) throw err;
    throw new ShellyNetworkError(`Shelly request ${redactUrl(url)} failed: ${networkFailureReason(err)}`, {
      cause: err,
      timedOut: true,
    });
  }
}

/**
 * fetch, with a network failure (unreachable, connection reset, timeout) reported by device address and cause instead
 * of undici's bare "fetch failed".
 */
async function send(url: string, init: RequestInit): Promise<Response> {
  try {
    return await fetch(url, init);
  } catch (err) {
    throw new ShellyNetworkError(`Shelly request ${redactUrl(url)} failed: ${networkFailureReason(err)}`, {
      cause: err,
      timedOut: isTimeout(err),
      sent: !NOT_SENT.has(causeCode(err)),
    });
  }
}

function causeCode(err: unknown): string {
  const code = err instanceof Error ? (err.cause as { code?: unknown } | undefined)?.code : undefined;
  return typeof code === 'string' ? code : '';
}

function networkFailureReason(err: unknown): string {
  if (isTimeout(err)) {
    return 'the device did not answer in time';
  }
  const cause = err instanceof Error ? (err.cause as { code?: unknown; message?: unknown } | undefined) : undefined;
  const detail =
    typeof cause?.code === 'string' ? cause.code : typeof cause?.message === 'string' ? cause.message : null;
  return detail ? `the device could not be reached (${detail})` : 'the device could not be reached';
}

/** The URL without its query string, for error messages. */
function redactUrl(url: string): string {
  const index = url.indexOf('?');
  return index === -1 ? url : url.slice(0, index);
}

function asHeaderRecord(headers: HeadersInit | undefined): Record<string, string> {
  if (!headers) return {};
  if (headers instanceof Headers) return Object.fromEntries(headers.entries());
  if (Array.isArray(headers)) return Object.fromEntries(headers);
  return headers;
}

function buildDigestAuthorization(
  challenge: string,
  url: string,
  method: string,
  username: string,
  password: string,
): string {
  const params = parseDigestChallenge(challenge);
  const algorithm = params.algorithm?.trim().toUpperCase();
  if (algorithm !== 'SHA-256') throw new Error('Shelly Digest requires SHA-256');
  const hash = sha256;
  const nonce = params.nonce;
  const realm = params.realm;
  if (!nonce || !realm) {
    throw new Error('Incomplete Shelly Digest challenge');
  }

  const requestUrl = new URL(url);
  const uri = `${requestUrl.pathname}${requestUrl.search}`;
  const qop = params.qop
    ?.split(',')
    .map((value) => value.trim())
    .includes('auth')
    ? 'auth'
    : undefined;
  const nc = '00000001';
  const cnonce = randomBytes(8).toString('hex');
  const ha1 = hash(`${username}:${realm}:${password}`);
  const ha2 = hash(`${method}:${uri}`);
  const response = qop ? hash(`${ha1}:${nonce}:${nc}:${cnonce}:${qop}:${ha2}`) : hash(`${ha1}:${nonce}:${ha2}`);
  const parts = [
    `username="${username}"`,
    `realm="${realm}"`,
    `nonce="${nonce}"`,
    `uri="${uri}"`,
    `response="${response}"`,
    `algorithm=${algorithm}`,
  ];
  if (params.opaque) parts.push(`opaque="${params.opaque}"`);
  if (qop) parts.push(`qop=${qop}`, `nc=${nc}`, `cnonce="${cnonce}"`);
  return `Digest ${parts.join(', ')}`;
}

function parseDigestChallenge(challenge: string): Record<string, string> {
  const digest = challenge.replace(/^Digest\s+/i, '');
  const params: Record<string, string> = {};
  for (const match of digest.matchAll(/([a-zA-Z0-9_-]+)=(?:"([^"]*)"|([^,]*))/g)) {
    params[match[1].toLowerCase()] = match[2] ?? match[3] ?? '';
  }
  return params;
}

/** Shelly Gen2+ protocol hash, never used for application password storage. */
export function sha256(value: string): string {
  return createHash('sha256').update(value).digest('hex');
}
