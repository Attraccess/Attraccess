import { type QueryClient } from '@tanstack/react-query';
import { UseGetCurrentKeyFn } from '@attraccess/react-query-client';
import { resumeLiveUpdates } from './live-updates';

/** Set while the user reload after a sign-in runs: its failure is reported, not read as "still signed out". */
export const SIGN_IN_RELOAD_KEY = ['auth-sign-in-reload'] as const;

export async function restoreAuthentication(queryClient: QueryClient): Promise<void> {
  queryClient.setQueryData(['auth-logout-status'], 'idle');
  resumeLiveUpdates();
  queryClient.setQueryData(SIGN_IN_RELOAD_KEY, true);
  try {
    await queryClient.invalidateQueries({ queryKey: UseGetCurrentKeyFn() });
  } finally {
    queryClient.setQueryData(SIGN_IN_RELOAD_KEY, false);
  }
}

/**
 * The server ended this session (a 401 while a user was loaded: disabled, signed out elsewhere, expired). Drops what
 * the signed-out user could see, like a logout does, so the next sign-in in this tab starts clean. The current-user
 * query itself is left to its caller, which answers it with `null` (signed out).
 */
export function forgetEndedSession(queryClient: QueryClient): void {
  const currentUserKey = JSON.stringify(UseGetCurrentKeyFn());
  queryClient.removeQueries({
    predicate: (query) =>
      JSON.stringify(query.queryKey) !== currentUserKey && query.queryKey[0] !== 'auth-logout-status',
  });
  queryClient.getMutationCache().clear();
}
