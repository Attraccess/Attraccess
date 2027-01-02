import { matchPath } from 'react-router-dom';

export const REGISTER_PATH = '/register';
export const FORGOT_PASSWORD_PATH = '/forgot-password';

/** What the pages before sign-in hand to each other in the history state. */
export interface SignedOutLocationState {
  /** The address the visitor wanted, kept while they are on one of the two pages above. */
  returnTo?: string;
  /** Set when registration sends a visitor back because it is off. */
  signupClosed?: boolean;
}

/** Whether the router shows one of the two pages here: it ignores case, decodes letters and drops a last slash. */
export function isSignInDetour(pathname: string): boolean {
  let decoded = pathname;
  try {
    decoded = decodeURIComponent(pathname);
  } catch {
    // Not an encoding the router could read either.
  }
  return [REGISTER_PATH, FORGOT_PASSWORD_PATH].some((path) => matchPath(path, decoded) !== null);
}

/** Only an address inside this app, and none of the two pages that lead back to it; `/` otherwise. */
export function toReturnPath(value: unknown): string {
  if (typeof value !== 'string' || !value.startsWith('/')) return '/';
  let url: URL;
  try {
    url = new URL(value, window.location.origin);
  } catch {
    // `//` alone, for example, is no address at all.
    return '/';
  }
  // `//host`, `/\host` and the like resolve to another origin.
  if (url.origin !== window.location.origin) return '/';
  return isSignInDetour(url.pathname) ? '/' : value;
}
