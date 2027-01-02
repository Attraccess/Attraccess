// What the sidecars share about who may talk to them: the service token and the addresses that are only this host.
import { createHash, timingSafeEqual } from 'node:crypto';
import { isIPv6 } from 'node:net';

/** 32 to 512 printable ASCII characters without spaces, for example `openssl rand -base64 48`. */
export const SERVICE_TOKEN_PATTERN = /^[\x21-\x7e]{32,512}$/;

const digest = (value: string) => createHash('sha256').update(value).digest();

/**
 * A check whether a token is one of the accepted ones. Tokens are compared as SHA-256 digests in constant time, and
 * every accepted token is always compared, so the time does not reveal which one matched.
 */
export function tokenMatcher(tokens: readonly string[]): (token: string) => boolean {
  const digests = tokens.map(digest);
  return (token) => {
    const candidate = digest(token);
    let matched = false;
    for (const accepted of digests) matched = timingSafeEqual(accepted, candidate) || matched;
    return matched;
  };
}

/** The token of `Authorization: Bearer <token>`, or undefined when the header is not one well-formed token. */
export function bearerToken(header: string | string[] | undefined): string | undefined {
  const token = typeof header === 'string' ? /^Bearer ([^\s]+)$/i.exec(header)?.[1] : undefined;
  return token !== undefined && SERVICE_TOKEN_PATTERN.test(token) ? token : undefined;
}

/** Whether `Authorization: Bearer <token>` names one of the accepted tokens. */
export function bearerTokenMatches(header: string | string[] | undefined, tokens: readonly string[]): boolean {
  const token = bearerToken(header);
  return token !== undefined && tokenMatcher(tokens)(token);
}

/** True for the loopback bind addresses and names. Anything else (0.0.0.0, ::, a LAN address) is a remote bind. */
export function isLoopbackHost(host: string): boolean {
  const bare = host.replace(/^\[|\]$/g, '').toLowerCase();
  return bare === 'localhost' || bare === '::1' || /^127(\.\d{1,3}){3}$/.test(bare);
}

const HOST_NAME = /^[a-z0-9_-]+(\.[a-z0-9_-]+)*$/;

/**
 * One allowed-hosts entry in the form a `Host` header carries it: lowercase, without a trailing dot, and an IPv6
 * literal in brackets. Null when the entry is not a bare host name or address (a port, scheme or path).
 */
export function normaliseAllowedHost(entry: string): string | null {
  const host = entry.trim().toLowerCase().replace(/\.$/, '');
  const literal = host.startsWith('[') && host.endsWith(']') ? host.slice(1, -1) : host;
  if (isIPv6(literal)) return `[${literal}]`;
  return HOST_NAME.test(host) ? host : null;
}
