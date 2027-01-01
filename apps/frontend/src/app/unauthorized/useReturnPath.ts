import { useLocation } from 'react-router-dom';
import { isSignInDetour, SignedOutLocationState, toReturnPath } from './returnPath';

/**
 * Where a signed-out visitor is headed. Registration and "Forgot password" keep it in the history state; everywhere
 * else the sign-in page is shown at the wanted address itself.
 */
export function useReturnPath(): string {
  const { pathname, search, hash, state } = useLocation();
  if (isSignInDetour(pathname)) return toReturnPath((state as SignedOutLocationState | null)?.returnTo);
  return toReturnPath(pathname + search + hash);
}
