import { useLocation } from 'react-router-dom';

export const REGISTER_PATH = '/register';
export const FORGOT_PASSWORD_PATH = '/forgot-password';

/** Only an address inside this app, and none of the two pages that lead back to it; `/` otherwise. */
export function toReturnPath(value: unknown): string {
  if (typeof value !== 'string' || !value.startsWith('/')) return '/';
  const url = new URL(value, window.location.origin);
  // `//host`, `/\host` and the like resolve to another origin.
  if (url.origin !== window.location.origin) return '/';
  const path = url.pathname.replace(/\/+$/, '');
  return path === REGISTER_PATH || path === FORGOT_PASSWORD_PATH ? '/' : value;
}

/**
 * Where a signed-out visitor is headed. Registration and "Forgot password" keep it in the history state; everywhere
 * else the sign-in page is shown at the wanted address itself.
 */
export function useReturnPath(): string {
  const { pathname, search, hash, state } = useLocation();
  const path = pathname.replace(/\/+$/, '');
  if (path === REGISTER_PATH || path === FORGOT_PASSWORD_PATH) {
    return toReturnPath((state as { returnTo?: unknown } | null)?.returnTo);
  }
  return toReturnPath(pathname + search + hash);
}
