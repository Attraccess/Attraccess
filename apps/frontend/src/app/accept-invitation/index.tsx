import { useCallback, useMemo, useRef, useState } from 'react';
import { Button, PageHeader, useUrlQuery } from '@attraccess/plugins-frontend-ui';
import { useNavigate } from 'react-router-dom';
import { Alert, AlertContent, AlertDescription, AlertTitle, Form } from '@heroui/react';
import { useTranslations } from '@attraccess/plugins-frontend-ui';
import en from './en.json';
import de from './de.json';
import API_ERROR_TRANSLATIONS_EN from '../../global-translations/api-errors.en.json';
import API_ERROR_TRANSLATIONS_DE from '../../global-translations/api-errors.de.json';
import { ApiError, useAcceptInvitation } from '@attraccess/react-query-client';
import { PasswordField } from '../../components/PasswordField';
import { useLogin } from '../../hooks/useAuth';
import { useToastMessage } from '../../components/toastProvider';
import { PolicyError } from '@attraccess/shared';
import { extractPolicyErrors } from '../../utils/policyErrors';

export function AcceptInvitation() {
  const query = useUrlQuery();
  const navigate = useNavigate();
  // The token errors are worded for an invitation, so they live in this page's own files, not in the shared ones.
  const { t, tExists } = useTranslations({
    en: { ...en, api: { ...API_ERROR_TRANSLATIONS_EN, ...en.api } },
    de: { ...de, api: { ...API_ERROR_TRANSLATIONS_DE, ...de.api } },
  });
  const toast = useToastMessage();

  const token = useMemo(() => query.get('token'), [query]);
  const email = useMemo(() => query.get('email'), [query]);

  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [serverErrors, setServerErrors] = useState<PolicyError[]>([]);
  const formRef = useRef<HTMLFormElement>(null);

  const { mutate: login } = useLogin();

  const { mutate: acceptInvitation, isPending } = useAcceptInvitation(undefined, {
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
      setServerErrors([]);
      toast.apiError({
        error: error as ApiError,
        t,
        tExists,
        baseTranslationKey: 'api',
        // A dead link's text says what to do next: too much to read in the default 5 seconds.
        duration: (error as ApiError).status === 401 ? 15000 : undefined,
      });
    },
  });

  const onSubmit = useCallback(() => {
    if (!formRef.current) {
      return;
    }

    if (!token || !email) {
      return;
    }

    if (!formRef.current.checkValidity()) {
      return;
    }

    if (password !== confirmPassword) {
      return;
    }

    setServerErrors([]);
    acceptInvitation({ body: { token, email, password } });
  }, [password, confirmPassword, token, email, acceptInvitation]);

  if (!token || !email) {
    return (
      <Alert status="danger">
        <AlertContent>
          <AlertTitle>{t('error.noTokenOrEmail.title')}</AlertTitle>
          <AlertDescription>{t('error.noTokenOrEmail.description')}</AlertDescription>
        </AlertContent>
      </Alert>
    );
  }

  return (
    <div>
      <PageHeader title={t('title')} />

      <Form
        ref={formRef}
        onSubmit={(e) => {
          e.preventDefault();
          onSubmit();
        }}
        className="flex flex-col gap-4"
      >
        <PasswordField
          value={password}
          onValueChange={(v) => {
            setPassword(v);
            setServerErrors([]);
          }}
          email={email}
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

        <Button variant="primary" isPending={isPending} type="submit">
          {t('actions.acceptInvitation')}
        </Button>
      </Form>
    </div>
  );
}
