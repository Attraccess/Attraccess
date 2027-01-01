import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useTranslations, useUrlQuery } from '@attraccess/plugins-frontend-ui';
import { useQueryClient } from '@tanstack/react-query';
import { useGetCurrentKey, useGetFirstTimeSetupStatusKey, useVerifyEmail } from '@attraccess/react-query-client';
import { Loading } from '../loading';
import { useAuth } from '../../hooks/useAuth';
import { DeadLinkNotice } from '../unauthorized/link-page/DeadLinkNotice';
import { LinkPageHeading } from '../unauthorized/link-page/LinkPageHeading';
import { LinkPageProblem } from '../unauthorized/link-page/LinkPageProblem';
import { SignInButton } from '../unauthorized/link-page/SignInButton';
import { isDeadLinkOnOpening } from '../unauthorized/link-page/linkError';
import { ResendVerificationLinkForm } from './ResendVerificationLinkForm';
import en from './en.json';
import de from './de.json';

export function VerifyEmail() {
  const query = useUrlQuery();
  const [error, setError] = useState<Error | null>(null);
  const [isSuccess, setIsSuccess] = useState(false);
  const { t } = useTranslations({ en, de });
  const { isAuthenticated } = useAuth();

  const token = useMemo(() => query.get('token'), [query]);
  const email = useMemo(() => query.get('email'), [query]);

  const queryClient = useQueryClient();
  const didSendRequest = useRef(false);

  const verifyEmail = useVerifyEmail(undefined, {
    // Offline it has to fail and say so, not spin until the browser is online again.
    networkMode: 'always',
    onSettled: () => {
      // Confirming the first administrator completes the setup, also when the answer got lost on the way. Reset, not
      // just invalidate: the sign-in page redirects to the setup on the cached answer, also while a newer one is still
      // on its way.
      queryClient.resetQueries({ queryKey: [useGetFirstTimeSetupStatusKey] });
    },
    onSuccess: () => {
      queryClient.invalidateQueries({
        queryKey: [useGetCurrentKey],
      });
      setIsSuccess(true);
      setError(null);
    },
    onError: (error) => setError(error as Error),
  });

  const activateEmail = useCallback(() => {
    if (didSendRequest.current || !token || !email) {
      return;
    }

    didSendRequest.current = true;
    verifyEmail.mutate({ body: { token, email } });
  }, [token, email, verifyEmail]);

  useEffect(() => {
    // StrictMode replays effects before mutation observers resubscribe. Defer
    // the initial request so the discarded effect cannot leave a stale pending state.
    let cancelled = false;
    queueMicrotask(() => {
      if (!cancelled) activateEmail();
    });
    return () => {
      cancelled = true;
    };
  }, [activateEmail]);

  if (isSuccess) {
    return (
      <div className="flex flex-col gap-4" data-cy="verify-email-success-card">
        <LinkPageHeading>{t('success.title')}</LinkPageHeading>
        <p>{t(isAuthenticated ? 'success.messageSignedIn' : 'success.message')}</p>
        <SignInButton data-cy="verify-email-success-login-button" />
      </div>
    );
  }

  if (!token || !email || isDeadLinkOnOpening(error)) {
    return (
      <DeadLinkNotice advice={t(isAuthenticated ? 'deadLink.adviceSignedIn' : 'deadLink.advice')}>
        <ResendVerificationLinkForm initialEmail={email ?? ''} />
      </DeadLinkNotice>
    );
  }

  if (error) {
    return (
      <LinkPageProblem
        title={t('title')}
        error={error}
        onRetry={() => {
          setError(null);
          didSendRequest.current = false;
          activateEmail();
        }}
      />
    );
  }

  return <Loading />;
}
