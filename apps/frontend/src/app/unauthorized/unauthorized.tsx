import { memo, useEffect } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { useGetFirstTimeSetupStatus } from '@attraccess/react-query-client';
import { UnauthorizedLayout } from './unauthorized-layout/layout';
import { RegisterView } from './RegisterView';
import { SignInView } from './SignInView';
import { SSOLinkingRequiredModal } from './ssoLinkingRequiredModal';
import { PasswordResetForm } from './password-reset/passwordResetForm';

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
