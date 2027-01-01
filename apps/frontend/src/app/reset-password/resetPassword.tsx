import { useMemo, useRef, useState } from 'react';
import { Button, useTranslations, useUrlQuery } from '@attraccess/plugins-frontend-ui';
import { Form } from '@heroui/react';
import { useQueryClient } from '@tanstack/react-query';
import {
  checkPasswordResetToken,
  useChangePasswordViaResetToken,
  useGetCurrentKey,
} from '@attraccess/react-query-client';
import { PolicyError } from '@attraccess/shared';
import { Loading } from '../loading';
import { PasswordField } from '../../components/PasswordField';
import { extractPolicyErrors } from '../../utils/policyErrors';
import { getApiErrorMessage } from '../../utils/apiError';
import { DeadLinkNotice } from '../unauthorized/link-page/DeadLinkNotice';
import { LinkPageHeading } from '../unauthorized/link-page/LinkPageHeading';
import { LinkPageProblem } from '../unauthorized/link-page/LinkPageProblem';
import { LinkProblemAlert } from '../unauthorized/link-page/LinkProblemAlert';
import { SignInButton } from '../unauthorized/link-page/SignInButton';
import { isDeadLinkError } from '../unauthorized/link-page/linkError';
import { useLinkCheck } from '../unauthorized/link-page/useLinkCheck';
import { useAuth } from '../../hooks/useAuth';
import en from './en.json';
import de from './de.json';

const BLOCKED = 'PasswordResetBlockedAfterTwoFactorRecovery';

export function ResetPassword() {
  const query = useUrlQuery();
  const queryClient = useQueryClient();
  const { isAuthenticated } = useAuth();
  const { t } = useTranslations({ en, de });
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [serverErrors, setServerErrors] = useState<PolicyError[]>([]);
  const [submitError, setSubmitError] = useState<Error | null>(null);
  // `isPending` only changes with the next render, and a second request would find the link used up.
  const isSending = useRef(false);

  const token = useMemo(() => query.get('token'), [query]);
  const userId = useMemo(() => {
    const value = query.get('userId') ?? '';
    return /^[1-9]\d*$/.test(value) ? Number(value) : null;
  }, [query]);
  const link = token && userId ? { token, userId } : null;

  const change = useChangePasswordViaResetToken(undefined, {
    // Offline it has to fail and say so, not wait and send itself later.
    networkMode: 'always',
    onSuccess: () => {
      // The change ends every session of the account.
      queryClient.invalidateQueries({ queryKey: [useGetCurrentKey] });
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

  const check = useLinkCheck(
    ['password-reset', String(userId), String(token)],
    // Not after the change: it ends the session, which drops the answer, and the link is used up by then.
    link && !change.isSuccess
      ? async () => {
          const { data } = await checkPasswordResetToken({
            path: { userId: link.userId },
            body: { token: link.token },
            throwOnError: true,
          });
          return data;
        }
      : null,
  );

  const submit = () => {
    if (!link || isSending.current || password !== confirmPassword) return;
    isSending.current = true;
    setServerErrors([]);
    setSubmitError(null);
    change.mutate({ path: { userId: link.userId }, body: { token: link.token, password } });
  };

  if (change.isSuccess) {
    return (
      <div className="flex flex-col gap-4" data-cy="reset-password-success-card">
        <LinkPageHeading>{t('success.title')}</LinkPageHeading>
        <p>{t('success.message')}</p>
        <SignInButton data-cy="reset-password-success-go-to-login-button" />
      </div>
    );
  }

  const submitMessage = submitError && getApiErrorMessage(submitError as never);
  const isBlocked = submitMessage === BLOCKED || check.data?.status === 'blockedAfterTwoFactorRecovery';

  // No new link is offered while blocked: asking for one only sends a notice.
  if (isBlocked) {
    return (
      <div className="flex flex-col gap-4" data-cy="reset-password-blocked">
        <LinkPageHeading>{t('blocked.title')}</LinkPageHeading>
        <p>{t('blocked.message')}</p>
        <SignInButton />
      </div>
    );
  }

  // A refused submission: the link died while the form was open. A 400 there is about the input, not the link.
  const diedWhileOpen =
    !!submitError && isDeadLinkError(submitError) && (submitError as { status?: number }).status !== 400;

  if (!link || diedWhileOpen || isDeadLinkError(check.error)) {
    return (
      <DeadLinkNotice
        advice={t(isAuthenticated ? 'deadLink.adviceSignedIn' : 'deadLink.advice')}
        // A signed-in visitor is sent on from "Forgot password", and changes the password in the account instead.
        secondaryAction={isAuthenticated ? { label: t('deadLink.account'), to: '/account' } : undefined}
        primaryAction={isAuthenticated ? undefined : { label: t('deadLink.requestNew'), to: '/forgot-password' }}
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
    <Form
      onSubmit={(e) => {
        e.preventDefault();
        submit();
      }}
      className="w-full flex flex-col gap-4"
      data-cy="reset-password-form"
    >
      <LinkPageHeading>{t('title')}</LinkPageHeading>
      <PasswordField
        value={password}
        onValueChange={(v) => {
          setPassword(v);
          setServerErrors([]);
        }}
        serverErrors={serverErrors}
        passwordLabel={t('inputs.password')}
        confirmationLabel={t('inputs.confirmPassword')}
        showConfirmation
        confirmationValue={confirmPassword}
        onConfirmationChange={setConfirmPassword}
        isRequired
        autoComplete="new-password"
        dataCyPrefix="reset-password"
      />
      {submitError && <LinkProblemAlert error={submitError} />}
      <Button
        variant="primary"
        className="w-full mt-2"
        type="submit"
        isPending={change.isPending}
        data-cy="reset-password-submit-button"
      >
        {t('submit')}
      </Button>
    </Form>
  );
}
