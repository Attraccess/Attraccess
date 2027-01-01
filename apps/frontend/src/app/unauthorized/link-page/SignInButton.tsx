import { Button, useTranslations } from '@attraccess/plugins-frontend-ui';
import { useNavigate } from 'react-router-dom';
import { useAuth } from '../../../hooks/useAuth';
import en from './en.json';
import de from './de.json';

interface SignInButtonProps {
  variant?: 'primary' | 'outline';
  'data-cy'?: string;
}

/** Leads to the sign-in page, or into the app for a visitor who is signed in already. */
export function SignInButton({ variant = 'primary', 'data-cy': dataCy }: Readonly<SignInButtonProps>) {
  const { t } = useTranslations({ en, de });
  const { isAuthenticated } = useAuth();
  const navigate = useNavigate();

  return (
    <Button variant={variant} className="w-full" onPress={() => navigate('/')} data-cy={dataCy}>
      {t(isAuthenticated ? 'openApp' : 'signIn')}
    </Button>
  );
}
