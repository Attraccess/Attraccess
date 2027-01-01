import { useEffect, useState } from 'react';
import { useIsLocalSignupEnabled } from '@attraccess/react-query-client';
import { LoginFormHeader } from './LoginFormHeader';
import { LoginFormContent } from './LoginFormContent';

export interface LoginFormProps {
  onNeedsAccount: (() => void) | null;
  onForgotPassword: () => void;
}

/** The last answer to "is self-registration on" in this browser. Storage can be unavailable. */
const SIGNUP_KEY = 'attraccess.localSignup';

function wasSignupOff(): boolean {
  try {
    return window.localStorage.getItem(SIGNUP_KEY) === 'off';
  } catch {
    return false;
  }
}

export function LoginForm(props: LoginFormProps) {
  // Only "Create an account" depends on the setting: the form never waits for it.
  const { data: localSignup } = useIsLocalSignupEnabled();
  const [wasOff] = useState(wasSignupOff);

  useEffect(() => {
    if (!localSignup) return;
    try {
      window.localStorage.setItem(SIGNUP_KEY, localSignup.value ? 'on' : 'off');
    } catch {
      // Remembering is a convenience only.
    }
  }, [localSignup]);

  // Until the answer is known the offer keeps its room, so the form does not move when it arrives. A browser that last
  // saw self-registration off keeps none, so such an instance does not show a hole above the form.
  const keepsSignupRoom = localSignup ? localSignup.value : !wasOff;

  return (
    <>
      <LoginFormHeader
        onNeedsAccount={keepsSignupRoom ? props.onNeedsAccount : null}
        isLocalSignupEnabled={!!localSignup?.value}
      />
      <LoginFormContent {...props} />
    </>
  );
}
