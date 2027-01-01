import type { ReactNode } from 'react';
import { LoginFormContent } from './LoginFormContent';

export interface LoginFormProps {
  /** Opens "Forgot password" in place, for the kiosk, which has no links out. Otherwise it is a link to its page. */
  onForgotPassword?: () => void;
  /** Shown under the heading, above the fields. */
  notices?: ReactNode;
  /** The other ways to sign in, below the "Sign in" button. */
  alternatives?: ReactNode;
  /** The offer to create an account, at the end. */
  signup?: ReactNode;
}

export function LoginForm(props: Readonly<LoginFormProps>) {
  return <LoginFormContent {...props} />;
}
