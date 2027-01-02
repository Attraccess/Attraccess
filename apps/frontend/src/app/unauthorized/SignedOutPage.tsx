import { Navigate } from 'react-router-dom';
import { useAuth } from '../../hooks/useAuth';
import { Unauthorized, UnauthorizedProps } from './unauthorized';
import { useReturnPath } from './useReturnPath';

/** `/register` and `/forgot-password`: pages for visitors only. Who is signed in goes on into the app. */
export function SignedOutPage({ view }: Readonly<Required<UnauthorizedProps>>) {
  const { isAuthenticated } = useAuth();
  const returnTo = useReturnPath();

  if (isAuthenticated) return <Navigate to={returnTo} replace />;

  return <Unauthorized view={view} />;
}
