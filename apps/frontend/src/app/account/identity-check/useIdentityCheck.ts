import { useState } from 'react';
import {
  SelfIdentityCheckDto,
  SelfIdentityCheckMethod,
  SelfIdentityCheckOptionsDto,
  SelfIdentityCheckRequirement,
  useGetIdentityCheckOptions,
} from '@attraccess/react-query-client';
import { isCurrentPasswordComplete } from './isCurrentPasswordComplete';

export interface IdentityCheckState {
  /** What the server offers this user; undefined while it loads. */
  options: SelfIdentityCheckOptionsDto | undefined;
  hasLoadError: boolean;
  /** The chosen method with what the user entered for it. */
  check: SelfIdentityCheckDto | undefined;
  setCheck: (check: SelfIdentityCheckDto) => void;
  /** Whether the change can be sent. */
  isReady: boolean;
  /** The part of the request body that carries the proof. */
  body: { identityCheck?: SelfIdentityCheckDto };
  /** Forgets the proof, which works only once, and asks the server again what it offers. */
  reset: () => void;
}

/** Shared by a form that needs an identity check and the {@link IdentityCheck} it shows. */
export function useIdentityCheck(): IdentityCheckState {
  const { data: options, isError, refetch } = useGetIdentityCheckOptions();
  const [entered, setEntered] = useState<SelfIdentityCheckDto>();

  const firstMethod = options?.methods[0];
  // A method the server no longer offers, such as a passkey deleted since, does not stay chosen.
  const chosen = entered && options?.methods.includes(entered.method) ? entered : undefined;
  const check = chosen ?? (firstMethod ? { method: firstMethod } : undefined);

  return {
    options,
    hasLoadError: isError && !options,
    check,
    setCheck: setEntered,
    isReady: isIdentityCheckReady(options, check),
    body: options?.requirement === SelfIdentityCheckRequirement.REQUIRED ? { identityCheck: check } : {},
    reset: () => {
      setEntered(undefined);
      void refetch();
    },
  };
}

function isIdentityCheckReady(
  options: SelfIdentityCheckOptionsDto | undefined,
  check: SelfIdentityCheckDto | undefined,
) {
  if (options?.requirement === SelfIdentityCheckRequirement.NOT_REQUIRED) return true;
  if (options?.requirement !== SelfIdentityCheckRequirement.REQUIRED) return false;
  switch (check?.method) {
    case SelfIdentityCheckMethod.PASSWORD:
      return isCurrentPasswordComplete(check, options.twoFactorCodeRequired);
    case SelfIdentityCheckMethod.PASSKEY:
      return Boolean(check.passkeyResponse);
    case SelfIdentityCheckMethod.SSO:
      return options.ssoConfirmed;
    default:
      return false;
  }
}
