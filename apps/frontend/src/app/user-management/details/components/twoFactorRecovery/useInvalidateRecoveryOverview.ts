import { useQueryClient } from '@tanstack/react-query';
import { useGetUserTwoFactorRecoveryKey } from '@attraccess/react-query-client';

/** Refreshes the recovery overviews after a mutation changed a request or issued a code. */
export function useInvalidateRecoveryOverview(): () => Promise<void> {
  const queryClient = useQueryClient();
  return () => queryClient.invalidateQueries({ queryKey: [useGetUserTwoFactorRecoveryKey] });
}
