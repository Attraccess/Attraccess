import { useMemo, useRef, useState } from 'react';
import { Button, useTranslations, useUrlQuery } from '@attraccess/plugins-frontend-ui';
import { useNavigate } from 'react-router-dom';
import { Form } from '@heroui/react';
import { checkInvitation, useAcceptInvitation } from '@attraccess/react-query-client';
import { PolicyError } from '@attraccess/shared';
import { Loading } from '../loading';
import { PasswordField } from '../../components/PasswordField';
import { useAuth, useLogin } from '../../hooks/useAuth';
import { useToastMessage } from '../../components/toastProvider';
import { extractPolicyErrors } from '../../utils/policyErrors';
import { DeadLinkNotice } from '../unauthorized/link-page/DeadLinkNotice';
import { LinkPageHeading } from '../unauthorized/link-page/LinkPageHeading';
import { FORGOT_PASSWORD_PATH } from '../unauthorized/returnPath';
import { LinkPageProblem } from '../unauthorized/link-page/LinkPageProblem';
import { LinkProblemAlert } from '../unauthorized/link-page/LinkProblemAlert';
import { isDeadLinkError, isDeadLinkOnOpening } from '../unauthorized/link-page/linkError';
import { useLinkCheck } from '../unauthorized/link-page/useLinkCheck';
import en from './en.json';
import de from './de.json';

export function AcceptInvitation() {
  const query = useUrlQuery();
  const navigate = useNavigate();
  const { isAuthenticated } = useAuth();
  const { t } = useTranslations({ en, de });
  const toast = useToastMessage();

  const token = useMemo(() => query.get('token'), [query]);
  const email = useMemo(() => query.get('email'), [query]);
  const link = token && email ? { token, email } : null;

  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [serverErrors, setServerErrors] = useState<PolicyError[]>([]);
  const [submitError, setSubmitError] = useState<Error | null>(null);
  // `isPending` only changes with the next render, and a second request would find the link used up.
  const isSending = useRef(false);

  const { mutate: login } = useLogin();

  const check = useLinkCheck(
    ['invitation', String(email), String(token)],
    link &&
      (async () => {
        const { data } = await checkInvitation({ body: link, throwOnError: true });
        return data;
      }),
  );

  const accept = useAcceptInvitation(undefined, {
    // Offline it has to fail and say so, not wait and send itself later.
    networkMode: 'always',
    onSuccess: (user) => {
      toast.success({
        title: t('success.title'),
        description: t('success.description'),
      });
      login({
        username: user.username,
        password,
        tokenLocation: 'cookie',
      });
      navigate('/');
    },
    onError: (error) => {
      const policyErrors = extractPolicyErrors(error);
      if (policyErrors) {
        setServerErrors(policyErrors);
        return;
      }
      setSubmitError(error as Error);
    },
    onSettled: () => {
      isSending.current = false;
    },
  });

  const submit = () => {
    if (!link || isSending.current || password !== confirmPassword) return;
    isSending.current = true;
    setServerErrors([]);
    setSubmitError(null);
    accept.mutate({ body: { ...link, password } });
  };

  // The link can also die while the form is open.
  if (!link || isDeadLinkError(submitError) || isDeadLinkOnOpening(check.error)) {
    return (
      <DeadLinkNotice
        advice={t(isAuthenticated ? 'deadLink.adviceSignedIn' : 'deadLink.advice')}
        secondaryAction={
          isAuthenticated ? undefined : { label: t('deadLink.forgotPassword'), to: FORGOT_PASSWORD_PATH }
        }
      />
    );
  }

  if (check.error) {
    return <LinkPageProblem title={t('title')} error={check.error} onRetry={() => check.refetch()} />;
  }

  if (!check.data) {
    return <Loading />;
  }

  return (
    <div className="flex flex-col gap-4">
      <LinkPageHeading>{t('title')}</LinkPageHeading>
      <div className="break-words" data-cy="accept-invitation-account">
        <p>{t('account.username', { username: check.data.username })}</p>
        <p>{t('account.email', { email: check.data.email })}</p>
      </div>

      <Form
        onSubmit={(e) => {
          e.preventDefault();
          submit();
        }}
        className="flex flex-col gap-4"
      >
        <PasswordField
          value={password}
          onValueChange={(v) => {
            setPassword(v);
            setServerErrors([]);
          }}
          username={check.data.username}
          email={check.data.email}
          serverErrors={serverErrors}
          passwordLabel={t('inputs.password.label')}
          confirmationLabel={t('inputs.confirmPassword.label')}
          showConfirmation
          confirmationValue={confirmPassword}
          onConfirmationChange={setConfirmPassword}
          isRequired
          autoComplete="new-password"
          dataCyPrefix="accept-invitation"
        />

        {submitError && <LinkProblemAlert error={submitError} />}

        <Button variant="primary" className="w-full mt-2" isPending={accept.isPending} type="submit">
          {t('actions.acceptInvitation')}
        </Button>
      </Form>
    </div>
  );
}
