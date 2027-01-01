import type { ApiError } from '@attraccess/react-query-client';
import { getApiErrorMessage } from '../../../utils/apiError';

/** The server's answers to a link that does not work. Other refusals, such as one by a firewall, are not the link's. */
const DEAD_LINK_MESSAGES = [
  'Invalid token',
  'UserEmailInvalidVerificationTokenException',
  'UserEmailVerificationTokenExpiredException',
  'DeleteAccountTokenInvalidException',
  'DeleteAccountTokenExpiredException',
];

/** Whether the server refused the link itself, so that trying the same link again cannot help. */
export function isDeadLinkError(error: Error | null): boolean {
  return error !== null && DEAD_LINK_MESSAGES.includes(getApiErrorMessage(error));
}

/** The same for a request made on opening, where everything sent comes from the link: a 400 is then about the link. */
export function isDeadLinkOnOpening(error: Error | null): boolean {
  return isDeadLinkError(error) || (error as ApiError | null)?.status === 400;
}
