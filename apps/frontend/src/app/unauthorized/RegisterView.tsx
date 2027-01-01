import { useEffect, useState } from 'react';
import { Navigate } from 'react-router-dom';
import { Spinner } from '@heroui/react';
import { Button, StatusAlert, useTranslations } from '@attraccess/plugins-frontend-ui';
import { useGetFirstTimeSetupStatus, useIsLocalSignupEnabled } from '@attraccess/react-query-client';
import { focusPageHeading } from '../../utils/page-transitions/useFocusPageHeading';
import { AlternativeSignIn } from './AlternativeSignIn';
import { RegistrationForm } from './registrationForm';
import { SignedOutLocationState } from './returnPath';
import { SignedOutLink } from './SignedOutLink';
import { useReturnPath } from './useReturnPath';
import en from './registrationForm.en.json';
import de from './registrationForm.de.json';

const SIGNUP_CLOSED: SignedOutLocationState = { signupClosed: true };

/** The registration page, once it is known that visitors may register here. */
export function RegisterView() {
  const { t } = useTranslations({ en, de });
  const returnTo = useReturnPath();
  const { data: localSignup, isError, isFetching, refetch } = useIsLocalSignupEnabled();
  const { isLoading: isCheckingSetup } = useGetFirstTimeSetupStatus();
  // Once shown, the form stays: a later answer must not take away what was typed or the "check your email" screen.
  const [isOpen, setIsOpen] = useState(false);
  if (!isOpen && localSignup?.value && !isCheckingSetup) setIsOpen(true);
  // A retry makes the query "pending" again. The error stays meanwhile, so its button keeps the focus.
  const [hasFailed, setHasFailed] = useState(false);
  if (!hasFailed && !isOpen && isError) setHasFailed(true);

  // The form takes the place of the button that was pressed: without this, the focus would be nowhere.
  const opensAfterRetry = isOpen && hasFailed;
  useEffect(() => {
    if (!opensAfterRetry) return;
    let isCancelled = false;
    void focusPageHeading(null, () => isCancelled);
    return () => {
      isCancelled = true;
    };
  }, [opensAfterRetry]);

  if (isOpen) {
    return (
      <RegistrationForm
        alternatives={<AlternativeSignIn redirectTo={new URL(returnTo, window.location.origin).toString()} />}
      />
    );
  }

  if (localSignup && !localSignup.value) {
    // Replaces this entry, so that Back does not lead here again.
    return <Navigate to={returnTo} replace state={SIGNUP_CLOSED} />;
  }

  if (!localSignup && hasFailed) {
    return (
      <div className="space-y-6">
        <h1 className="text-3xl font-bold">{t('title')}</h1>
        <StatusAlert status="danger" role="alert" title={t('loadError.title')} data-cy="registration-load-error">
          {t('loadError.description')}
        </StatusAlert>
        <Button variant="primary" className="w-full" isPending={isFetching} onPress={() => void refetch()}>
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
      <Spinner aria-label={t('loading')} />
    </div>
  );
}
