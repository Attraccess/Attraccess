import { MutationCache, type Query } from '@tanstack/react-query';
import { UseGetCurrentKeyFn } from '@attraccess/react-query-client';
import { shouldRetryQuery } from './retryRules';
import { StatusFollowingQueryClient } from './followResourceStatus';
import { isUnauthenticatedError } from './isUnauthenticatedError';

export { DEFAULT_RETRIES } from './retryRules';

const CURRENT_USER_KEY = JSON.stringify(UseGetCurrentKeyFn());

/**
 * Any request refused with 401 while a user is loaded may mean the server ended the session (the user was disabled
 * or signed out elsewhere). Asking for the current user again settles it: a 401 there signs the app out (see useAuth),
 * a 200 keeps it signed in. A running current-user request is reused, so a burst of 401s asks only once.
 */
function recheckSessionAfter401(error: unknown, query?: Query): void {
  if (!isUnauthenticatedError(error)) return;
  if (query && JSON.stringify(query.queryKey) === CURRENT_USER_KEY) return;
  if (!queryClient.getQueryData(UseGetCurrentKeyFn())) return;
  void queryClient.refetchQueries({ queryKey: UseGetCurrentKeyFn(), exact: true }, { cancelRefetch: false });
}

export const queryClient = new StatusFollowingQueryClient({
  mutationCache: new MutationCache({ onError: (error) => recheckSessionAfter401(error) }),
  defaultOptions: {
    queries: {
      refetchOnWindowFocus: true,
      refetchOnReconnect: true,
      retry: shouldRetryQuery,
    },
    // Offline, an action fails at once and says so. The default would hold it and send it later on its own, which
    // leaves a button spinning and can sign someone in after they have walked away. What has to reach the server even
    // late (signing out, closing a window opened for others) or runs unseen sets `networkMode: 'online'` itself.
    mutations: { networkMode: 'always' },
  },
});

// On the first refused attempt ('failed' is dispatched per retry, 'error' at the end), not only after the retries,
// so the app falls back to the sign-in page at once.
queryClient.getQueryCache().subscribe((event) => {
  if (event.type !== 'updated') return;
  if (event.action.type === 'failed' || event.action.type === 'error') {
    recheckSessionAfter401(event.action.error, event.query);
  }
});
