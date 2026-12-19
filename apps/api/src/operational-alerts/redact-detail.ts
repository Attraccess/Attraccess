/** A detail is at most this long after redaction. */
export const MAX_DETAIL_LENGTH = 300;

const REDACTED = '[redacted]';

/**
 * Patterns of values that must never reach an alert: credentials, tokens and URLs (which may carry credentials or
 * tokens in their user info or query). Applied in order; each match is replaced.
 */
const SECRET_PATTERNS: RegExp[] = [
  // Any URL: user info and query strings can hold secrets, and the host is configuration the fixer already knows.
  /\b[a-z][a-z0-9+.-]*:\/\/[^\s"'<>]+/gi,
  // Authorization header values.
  /\b(bearer|basic|digest)\s+[A-Za-z0-9._~+/=-]+/gi,
  // JSON Web Tokens and similar dotted base64url blobs.
  /\beyJ[A-Za-z0-9_-]*\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]*/g,
  // key=value, key: value and "key":"value" pairs of secret-looking keys.
  /["']?\b[\w-]*(secret|password|passwd|pwd|token|api[_-]?key|apikey|authorization|credential|cookie|session|private[_-]?key)[\w-]*["']?\s*[:=]\s*("[^"]*"|'[^']*'|[^\s,;&}]+)/gi,
  // Long opaque strings (hex or base64 of 24+ characters) are probably keys or tokens.
  /\b[A-Za-z0-9+/_-]{32,}={0,2}/g,
];

/** Anything that looks like a structured response body: the first `{`, `[` or `<` and everything after it. */
const RAW_BODY = /[{[<][\s\S]*$/;

/**
 * Makes an error detail safe to store and send (ATT-1164): drops raw response bodies, removes values that look
 * like secrets, tokens or URLs, collapses whitespace and caps the length. Callers should pass status codes and
 * standard error codes only (e.g. `HTTP 401 (invalid_client)`, `ECONNREFUSED`); this is the safety net.
 */
export function redactDetail(detail: string | null | undefined): string | null {
  if (detail === null || detail === undefined) return null;
  let text = String(detail).replace(RAW_BODY, ' ');
  for (const pattern of SECRET_PATTERNS) text = text.replace(pattern, REDACTED);
  text = text.replace(/\s+/g, ' ').trim();
  if (!text) return null;
  return text.length > MAX_DETAIL_LENGTH ? `${text.slice(0, MAX_DETAIL_LENGTH - 1)}…` : text;
}
