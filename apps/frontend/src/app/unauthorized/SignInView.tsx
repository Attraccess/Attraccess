import { useEffect, useState } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { Alert, AlertContent, AlertDescription, AlertTitle } from '@heroui/react';
import { useTranslations } from '@attraccess/plugins-frontend-ui';
import { AlternativeSignIn } from './AlternativeSignIn';
import { LoginForm } from './loginForm';
import { SignedOutLocationState } from './returnPath';
import { SignupOffer } from './SignupOffer';
import { SsoErrorNotice } from './SsoErrorNotice';
import en from './loginForm.en.json';
import de from './loginForm.de.json';

/** The sign-in page: the form, and what a registration or an SSO sign-in that did not work has to say. */
export function SignInView() {
  const { t } = useTranslations({ en, de });
  const navigate = useNavigate();
  const { pathname, search, hash, state } = useLocation();
  const comesFromClosedSignup = !!(state as SignedOutLocationState | null)?.signupClosed;
  const [isSignupClosed] = useState(comesFromClosedSignup);

  // Said once: a reload, Back or a later sign-out at this address must not bring it up again.
  useEffect(() => {
    if (comesFromClosedSignup) navigate({ pathname, search, hash }, { replace: true, state: null });
  }, [comesFromClosedSignup, navigate, pathname, search, hash]);

  return (
    <LoginForm
      notices={
        <>
          {isSignupClosed && (
            <Alert status="accent" role="status" data-cy="signup-closed-notice">
              <AlertContent>
                <AlertTitle>{t('signupClosed.title')}</AlertTitle>
                <AlertDescription>{t('signupClosed.description')}</AlertDescription>
              </AlertContent>
            </Alert>
          )}
          <SsoErrorNotice />
        </>
      }
      alternatives={<AlternativeSignIn withPasskey />}
      signup={<SignupOffer />}
    />
  );
}
