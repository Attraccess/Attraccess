import { Navigate, useNavigate } from 'react-router-dom';
import { useAuth } from '../../hooks/useAuth';
import { UnauthorizedLayout } from '../unauthorized/unauthorized-layout/layout';
import { PasswordResetForm } from '../unauthorized/password-reset/passwordResetForm';

/** "Forgot password" at an address of its own, for the pages behind email links. */
export function ForgotPassword() {
  const { isAuthenticated } = useAuth();
  const navigate = useNavigate();

  if (isAuthenticated) {
    return <Navigate to="/" replace />;
  }

  return (
    <UnauthorizedLayout>
      <PasswordResetForm onGoBack={() => navigate('/')} />
    </UnauthorizedLayout>
  );
}
