import { useGetCurrent } from '@attraccess/react-query-client';

/**
 * Whether the signed-in person finds users by e-mail, for `UserSearch`: the API matches e-mail only for `users.read`
 * holders. Reads the current user the app cached at sign-in and never fetches it.
 */
export function useCanSearchByEmail(): boolean {
  const { data: currentUser } = useGetCurrent({}, undefined, { enabled: false });
  return currentUser?.effectivePermissions?.includes('users.read') ?? false;
}
