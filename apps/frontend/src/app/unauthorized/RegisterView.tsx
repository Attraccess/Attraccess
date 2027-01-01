import { useState } from 'react';
import { Navigate } from 'react-router-dom';
import { Alert, AlertContent, AlertDescription, AlertTitle, Spinner } from '@heroui/react';
import { Button, useTranslations } from '@attraccess/plugins-frontend-ui';
import { useGetFirstTimeSetupStatus, useIsLocalSignupEnabled } from '@attraccess/react-query-client';
import { AlternativeSignIn } from './AlternativeSignIn';
import { RegistrationForm } from './registrationForm';
import { SignedOutLink } from './SignedOutLink';
import { useReturnPath } from './returnPath';
import en from './registrationForm.en.json';
import de from './registrationForm.de.json';

/** The registration page, once it is known that visitors may register here. */
export function RegisterView() {
  const { t } = useTranslations({ en, de });
  const returnTo = useReturnPath();
  const { data: localSignup, isError, refetch } = useIsLocalSignupEnabled();
  const { isLoading: isCheckingSetup } = useGetFirstTimeSetupStatus();
  // Once shown, the form stays: a later answer must not take away what was typed or the "check your email" screen.
  const [isOpen, setIsOpen] = useState(false);
  if (!isOpen && localSignup?.value && !isCheckingSetup) setIsOpen(true);

  if (isOpen) {
    return (
      <RegistrationForm
        alternatives={<AlternativeSignIn redirectTo={new URL(returnTo, window.location.origin).toString()} />}
      />
    );
  }

  if (localSignup && !localSignup.value) {
    // Replaces this entry, so that Back does not lead here again.
    return <Navigate to={returnTo} replace state={{ signupClosed: performance.timeOrigin }} />;
  }

  if (!localSignup && isError) {
    return (
      <div className="space-y-6">
        <h1 className="text-3xl font-bold">{t('title')}</h1>
        <Alert status="danger" role="alert" data-cy="registration-load-error">
          <AlertContent>
            <AlertTitle>{t('loadError.title')}</AlertTitle>
            <AlertDescription>{t('loadError.description')}</AlertDescription>
          </AlertContent>
        </Alert>
        <Button variant="primary" className="w-full" onPress={() => void refetch()}>
          {t('loadError.retry')}
        </Button>
        <p className="text-center">
          <SignedOutLink to={returnTo}>{t('loadError.back')}</SignedOutLink>
        </p>
      </div>
    );
  }

  return (
    <div className="flex justify-center py-16" data-cy="registration-loading">
      <Spinner />
    </div>
  );
}
