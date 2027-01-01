import { skipToken, useQuery } from '@tanstack/react-query';

/**
 * Asks once, on opening, whether the link of a page still works; shared by the reset and the invitation page. Without a
 * `check` (an incomplete link) nothing is asked.
 */
export function useLinkCheck<T>(link: string[], check: (() => Promise<T>) | null) {
  return useQuery({
    queryKey: ['email-link-check', ...link],
    queryFn: check ?? skipToken,
    // Off once there is an answer: refetching everything, as after a lost live connection, must not replace an open form.
    enabled: (query) => query.state.status === 'pending',
    retry: false,
    // A network failure has to show, not wait for the browser to report that it is online again.
    networkMode: 'always',
    // The answer belongs to this visit: the link can be used up in the meantime.
    gcTime: 0,
  });
}
