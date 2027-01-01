import { useIsLocalSignupEnabled } from '@attraccess/react-query-client';
import { LoginFormHeader } from './LoginFormHeader';
import { LoginFormContent } from './LoginFormContent';

export interface LoginFormProps {
  onNeedsAccount: (() => void) | null;
  onForgotPassword: () => void;
}

export function LoginForm(props: LoginFormProps) {
  // Only "Create an account" depends on the setting: the form never waits for it.
  const { data: localSignup } = useIsLocalSignupEnabled();

  return (
    <>
      <LoginFormHeader {...props} isLocalSignupEnabled={!!localSignup?.value} />
      <LoginFormContent {...props} />
    </>
  );
}
