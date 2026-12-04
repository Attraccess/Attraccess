import { shouldRetryQuery } from './retryRules';
import { StatusFollowingQueryClient } from './followResourceStatus';

export { DEFAULT_RETRIES } from './retryRules';

export const queryClient = new StatusFollowingQueryClient({
  defaultOptions: {
    queries: {
      refetchOnWindowFocus: true,
      refetchOnReconnect: true,
      retry: shouldRetryQuery,
    },
  },
});
