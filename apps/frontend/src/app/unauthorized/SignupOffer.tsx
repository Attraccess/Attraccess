import { useEffect, useState } from 'react';
import { useTranslations } from '@attraccess/plugins-frontend-ui';
import { useIsLocalSignupEnabled } from '@attraccess/react-query-client';
import { SignedOutLink } from './SignedOutLink';
import { REGISTER_PATH } from './returnPath';
import { useReturnPath } from './useReturnPath';
import en from './loginForm.en.json';
import de from './loginForm.de.json';

/** The last answer to "is self-registration on" in this browser. Storage can be unavailable. */
const SIGNUP_KEY = 'attraccess.localSignup';

function wasSignupOff(): boolean {
  try {
    return window.localStorage.getItem(SIGNUP_KEY) === 'off';
  } catch {
    return false;
  }
}

/** "Don't have an account?" below the sign-in form, only when self-registration is known to be on. */
export function SignupOffer() {
  const { t } = useTranslations({ en, de });
  const returnTo = useReturnPath();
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

  // Until the answer is known the offer keeps its room, so the page does not move when it arrives. A browser that last
  // saw self-registration off keeps none.
  const keepsRoom = localSignup ? localSignup.value : !wasOff;
  if (!keepsRoom) return null;
  const isEnabled = !!localSignup?.value;

  return (
    <p
      className={`flex flex-wrap items-center justify-center gap-x-2 gap-y-1 text-sm text-muted ${
        isEnabled ? '' : 'invisible'
      }`}
      aria-hidden={!isEnabled}
    >
      <span>{t('noAccount')}</span>
      {isEnabled && (
        <SignedOutLink to={REGISTER_PATH} state={{ returnTo }} data-cy="login-form-sign-up-button">
          {t('signUpButton')}
        </SignedOutLink>
      )}
    </p>
  );
}
