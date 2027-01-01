import type { ApiError } from '@attraccess/react-query-client';
import { getApiErrorMessage } from '../../utils/apiError';

export type RegistrationField = 'username' | 'email';

export interface RegistrationFieldError {
  field: RegistrationField;
  /** Translation key of the message. */
  key: string;
}

/** Server messages that are about one field. Their texts are the shared `api` translations. */
const FIELD_BY_MESSAGE: Record<string, RegistrationField> = {
  'Username already exists': 'username',
  'Invalid username format': 'username',
  'Invalid username length': 'username',
  'Email already exists': 'email',
  ForbiddenSignupDomainException: 'email',
};

/** The field a failed registration is about, or null for errors that belong to no field (rate limit, mail, network). */
export function toRegistrationFieldError(error: unknown): RegistrationFieldError | null {
  const message = ((error as ApiError).body as { message?: unknown } | undefined)?.message;
  // The server checks addresses more strictly than the form; its validation answers with a list of English messages.
  if (Array.isArray(message)) {
    return message.some((item) => String(item).startsWith('email ')) ? { field: 'email', key: 'invalidEmail' } : null;
  }
  const text = getApiErrorMessage(error as ApiError);
  const field = Object.hasOwn(FIELD_BY_MESSAGE, text) ? FIELD_BY_MESSAGE[text] : undefined;
  return field ? { field, key: `api.${text}.description` } : null;
}
