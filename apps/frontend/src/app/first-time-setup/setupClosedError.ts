import type { ApiError } from '@attraccess/react-query-client';
import { getApiErrorMessage } from '../../utils/apiError';

/** What the API answers once the wizard may not create an account or store a setting any more. */
const SETUP_CLOSED_MESSAGES = ['First-time setup is already complete', 'First-time setup is no longer available'];

export function isSetupClosedError(error: unknown): boolean {
  const { status } = (error ?? {}) as { status?: number };
  return status === 403 && SETUP_CLOSED_MESSAGES.includes(getApiErrorMessage(error as ApiError));
}
