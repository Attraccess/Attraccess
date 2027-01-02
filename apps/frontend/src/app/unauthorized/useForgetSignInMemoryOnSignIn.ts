import { useEffect } from 'react';
import { useSignInMemory } from './useSignInMemory';

/** Nobody who signs out afterwards, on a shared kiosk for example, leaves their name to the next person. */
export function useForgetSignInMemoryOnSignIn(isAuthenticated: boolean) {
  useEffect(() => {
    if (isAuthenticated) useSignInMemory.setState({ identifier: '' });
  }, [isAuthenticated]);
}
