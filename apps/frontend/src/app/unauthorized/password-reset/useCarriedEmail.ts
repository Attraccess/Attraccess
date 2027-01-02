import { useEffect, useRef, useState } from 'react';
import { isValidEmail } from '../../../utils/email';
import { useSignInMemory } from '../useSignInMemory';

/** An address typed here is in the sign-in field afterwards. A username there is left alone. */
export function useCarriedEmail(): [string, (email: string) => void] {
  const [email, setEmail] = useState(() => {
    const identifier = useSignInMemory.getState().identifier.trim();
    return isValidEmail(identifier) ? identifier : '';
  });
  const latest = useRef(email);
  latest.current = email;

  // On leaving, by link or browser Back: not while typing, where half an address already looks like one.
  useEffect(
    () => () => {
      const typed = latest.current.trim();
      const { identifier, setIdentifier } = useSignInMemory.getState();
      if (isValidEmail(typed) && (!identifier.trim() || isValidEmail(identifier.trim()))) setIdentifier(typed);
    },
    [],
  );

  return [email, setEmail];
}
