import type { Request } from 'express';

/** The browser origin the ceremony runs in. Sent on every POST; the referer is a dev-proxy fallback. */
export function requestOrigin(request: { headers: Request['headers'] }): string | undefined {
  const origin = request.headers.origin;
  if (origin && origin !== 'null') {
    return origin;
  }

  const referer = request.headers.referer;
  if (!referer) {
    return undefined;
  }

  try {
    return new URL(referer).origin;
  } catch {
    return undefined;
  }
}
