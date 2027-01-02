import { ApiError } from '@attraccess/react-query-client';

/** The wording for a failed switch request whose message has none of its own: is the project known to be unchanged? */
export function switchErrorFallbackKey(error: unknown) {
  const { status } = (error ?? {}) as Partial<ApiError>;
  // No answer from the API itself: the switch may have happened.
  if (status === undefined || status === 502 || status === 504) return 'PROJECT_SWITCH_UNCONFIRMED';
  return 'PROJECT_SWITCH_FAILED';
}
