import { memo, useEffect } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { Alert, AlertContent, AlertDescription, AlertTitle } from '@heroui/react';
import { useTranslations } from '@attraccess/plugins-frontend-ui';
import { useGetFirstTimeSetupStatus } from '@attraccess/react-query-client';
import { LoginForm } from './loginForm';
import { UnauthorizedLayout } from './unauthorized-layout/layout';
import { AlternativeSignIn } from './AlternativeSignIn';
import { RegisterView } from './RegisterView';
import { SignupOffer } from './SignupOffer';
import { SsoErrorNotice } from './SsoErrorNotice';
import { SSOLinkingRequiredModal } from './ssoLinkingRequiredModal';
import { PasswordResetForm } from './password-reset/passwordResetForm';
import en from './loginForm.en.json';
import de from './loginForm.de.json';

function SignInView() {
  const { t } = useTranslations({ en, de });
  const { state } = useLocation();
  // Set by the registration page when registration is off. A reload starts a new document, so it does not come back.
  const isSignupClosed = (state as { signupClosed?: number } | null)?.signupClosed === performance.timeOrigin;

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

export interface UnauthorizedProps {
  view?: 'login' | 'register' | 'forgotPassword';
}

export const Unauthorized = memo(function UnauthorizedComponent({ view = 'login' }: UnauthorizedProps) {
  const navigate = useNavigate();
  const { search } = useLocation();
  const { data: setupStatus, isLoading: isCheckingSetup } = useGetFirstTimeSetupStatus();

  useEffect(() => {
    if (!isCheckingSetup && setupStatus?.available) {
      navigate('/first-time-setup', { replace: true });
    }
  }, [isCheckingSetup, navigate, setupStatus?.available]);

  return (
    <UnauthorizedLayout>
      {view === 'login' && <SignInView />}
      {view === 'register' && <RegisterView />}
      {view === 'forgotPassword' && <PasswordResetForm />}
      {/* Not part of the SSO buttons: SSO can come back to any address, also where none are shown. */}
      {new URLSearchParams(search).get('accountLinking') === 'required' && <SSOLinkingRequiredModal show />}
    </UnauthorizedLayout>
  );
});

Unauthorized.displayName = 'Unauthorized';
