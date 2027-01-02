import type { ApiError } from '@attraccess/react-query-client';
import type { PolicyError } from '@attraccess/shared';
import { getApiErrorMessage } from '../../utils/apiError';
import { extractPolicyErrors } from '../../utils/policyErrors';

/** Why a registration failed, by the place in the form where it is explained. */
export type RegistrationFailure =
  /** `key` is a translation key, so a shown message follows a language change. */
  | { at: 'username' | 'email'; key: string }
  | { at: 'password'; policyErrors: PolicyError[] }
  /** No field is the cause: rate limit, mail, network, license, unknown. */
  | { at: 'form'; error: unknown };

/** Server messages that are about one field. Their texts are the shared `api` translations. */
const FIELD_BY_MESSAGE: Record<string, 'username' | 'email'> = {
  'Username already exists': 'username',
  'Invalid username format': 'username',
  'Invalid username length': 'username',
  'Email already exists': 'email',
  ForbiddenSignupDomainException: 'email',
};

export function toRegistrationFailure(error: unknown): RegistrationFailure {
  const policyErrors = extractPolicyErrors(error);
  if (policyErrors) return { at: 'password', policyErrors };

  const message = ((error as ApiError).body as { message?: unknown } | undefined)?.message;
  // The server checks addresses more strictly than the form; its validation answers with a list of English messages.
  if (Array.isArray(message) && message.some((item) => String(item).startsWith('email '))) {
    return { at: 'email', key: 'invalidEmail' };
  }
  const text = getApiErrorMessage(error as ApiError);
  return Object.hasOwn(FIELD_BY_MESSAGE, text)
    ? { at: FIELD_BY_MESSAGE[text], key: `api.${text}.description` }
    : { at: 'form', error };
}
