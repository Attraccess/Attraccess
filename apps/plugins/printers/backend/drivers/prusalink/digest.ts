// HTTP Digest authentication (RFC 7616, MD5). Some PrusaLink versions send challenges without `qop` or `opaque` and
// with odd quoting, so the challenge is read leniently.
import { createHash, randomBytes } from 'node:crypto';

export interface DigestChallenge {
  realm: string;
  nonce: string;
  opaque: string | null;
  algorithm: string | null;
  /** Null: the old form without `qop`, `nc` and `cnonce` (RFC 2069). */
  qop: 'auth' | null;
}

const PARAMETER = /([a-z][a-z0-9_-]*)\s*=\s*(?:"((?:\\.|[^"\\])*)"|'([^']*)'|([^\s,;]*))/gi;

/** The digest challenge of a `WWW-Authenticate` header; null when there is none. */
export function parseChallenge(header: string | null): DigestChallenge | null {
  const start = header ? /(^|[\s,])digest\s+/i.exec(header) : null;
  if (!header || !start) return null;
  const values = new Map<string, string>();
  for (const [, key, quoted, single, bare] of header.slice(start.index + start[0].length).matchAll(PARAMETER)) {
    const name = key.toLowerCase();
    if (values.has(name)) continue;
    const value = quoted?.replace(/\\(.)/g, '$1') ?? single ?? bare.replace(/^["']+|["']+$/g, '');
    values.set(name, value);
  }
  const nonce = values.get('nonce');
  if (!nonce) return null;
  const offered = (values.get('qop') ?? '').split(/[\s,]+/).map((item) => item.toLowerCase());
  return {
    realm: values.get('realm') ?? '',
    nonce,
    opaque: values.get('opaque') ?? null,
    algorithm: values.get('algorithm') || null,
    qop: offered.includes('auth') ? 'auth' : null,
  };
}

export const md5 = (text: string): string => createHash('md5').update(text, 'utf8').digest('hex');

const quote = (value: string): string => `"${value.replace(/["\\]/g, '\\$&')}"`;

export interface DigestRequest {
  username: string;
  password: string;
  method: string;
  /** Path and query exactly as they are sent. */
  uri: string;
  /** How often this nonce was used, starting at 1. */
  count: number;
  cnonce?: string;
}

export function digestAuthorization(challenge: DigestChallenge, request: DigestRequest): string {
  const { username, password, method, uri, count } = request;
  const { realm, nonce, opaque, algorithm, qop } = challenge;
  const cnonce = request.cnonce ?? randomBytes(8).toString('hex');
  const nc = count.toString(16).padStart(8, '0');
  const sess = algorithm?.toLowerCase() === 'md5-sess';
  let ha1 = md5(`${username}:${realm}:${password}`);
  if (sess) ha1 = md5(`${ha1}:${nonce}:${cnonce}`);
  const ha2 = md5(`${method}:${uri}`);
  const response = md5(qop ? `${ha1}:${nonce}:${nc}:${cnonce}:${qop}:${ha2}` : `${ha1}:${nonce}:${ha2}`);
  const parts = [
    `username=${quote(username)}`,
    `realm=${quote(realm)}`,
    `nonce=${quote(nonce)}`,
    `uri=${quote(uri)}`,
    `response="${response}"`,
  ];
  if (algorithm) parts.push(`algorithm=${algorithm}`);
  if (qop) parts.push(`qop=${qop}`, `nc=${nc}`);
  if (qop || sess) parts.push(`cnonce="${cnonce}"`);
  if (opaque !== null) parts.push(`opaque=${quote(opaque)}`);
  return `Digest ${parts.join(', ')}`;
}
