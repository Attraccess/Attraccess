import { useCallback, useMemo, useRef, useState } from 'react';
import { Form, TextField, Label, Input } from '@heroui/react';
import { UserPlusIcon } from 'lucide-react';
import { Button, PageHeader, useTranslations } from '@attraccess/plugins-frontend-ui';
import { useQueryClient } from '@tanstack/react-query';
import {
  useCreateOneUser,
  UseFindManyKeyFn,
  UseGetFirstTimeSetupStatusKeyFn,
  ApiError,
  AuthenticationType,
} from '@attraccess/react-query-client';
import { PasswordField } from '../../../../components/PasswordField';
import { UsernameInput, USERNAME_RULES, useUsernameValidation } from '../../../../components/UsernameInput';
import { useToastMessage } from '../../../../components/toastProvider';
import { PolicyError } from '@attraccess/shared';
import { extractPolicyErrors } from '../../../../utils/policyErrors';
import API_ERROR_TRANSLATIONS_DE from '../../../../global-translations/api-errors.de.json';
import API_ERROR_TRANSLATIONS_EN from '../../../../global-translations/api-errors.en.json';
import en from './en.json';
import de from './de.json';

export type CreateAdminStepProps = {
  onSuccess?: () => void;
  isOverwrite?: boolean;
};

export function CreateAdminStep({ onSuccess, isOverwrite }: CreateAdminStepProps) {
  const { t, tExists } = useTranslations({
    en: { ...en, api: API_ERROR_TRANSLATIONS_EN },
    de: { ...de, api: API_ERROR_TRANSLATIONS_DE },
  });
  const toast = useToastMessage();
  const queryClient = useQueryClient();
  const formRef = useRef<HTMLFormElement>(null);

  const [username, setUsername] = useState('');
  const [email, setEmail] = useState('');
  const [firstName, setFirstName] = useState('');
  const [lastName, setLastName] = useState('');
  const [password, setPassword] = useState('');
  const [passwordConfirmation, setPasswordConfirmation] = useState('');
  const [serverErrors, setServerErrors] = useState<PolicyError[]>([]);

  const passwordsDontMatch = useMemo(
    () => password.length > 0 && passwordConfirmation.length > 0 && password !== passwordConfirmation,
    [password, passwordConfirmation],
  );

  const usernameValidationMessages = useMemo(
    () => ({
      length: t('usernameValidation.length', {
        min: USERNAME_RULES.minLength,
        max: USERNAME_RULES.maxLength,
      }),
      format: t('usernameValidation.format'),
    }),
    [t],
  );

  const { trimmed: trimmedUsername, isValid: isUsernameValid } = useUsernameValidation(
    username,
    usernameValidationMessages,
  );
  const trimmedEmail = useMemo(() => email.trim(), [email]);

  const canSubmit = useMemo(
    () =>
      isUsernameValid &&
      !!trimmedEmail &&
      password.length > 0 &&
      passwordConfirmation.length > 0 &&
      !passwordsDontMatch,
    [isUsernameValid, trimmedEmail, password, passwordConfirmation, passwordsDontMatch],
  );

  const { mutate: createUser, isPending } = useCreateOneUser(undefined, {
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: UseFindManyKeyFn() });
      queryClient.invalidateQueries({ queryKey: UseGetFirstTimeSetupStatusKeyFn() });
      setServerErrors([]);
      onSuccess?.();
    },
    onError: (error) => {
      // The answer may have been lost in a restart: when the account exists after all, the next try corrects it.
      queryClient.invalidateQueries({ queryKey: UseGetFirstTimeSetupStatusKeyFn() });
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
      });
    },
  });

  const handleSubmit = useCallback(() => {
    if (!formRef.current?.checkValidity() || !canSubmit) return;
    setServerErrors([]);
    createUser({
      body: {
        username: trimmedUsername,
        email: trimmedEmail,
        password,
        strategy: AuthenticationType.LOCAL_PASSWORD,
        ...(firstName.trim() ? { firstName: firstName.trim() } : {}),
        ...(lastName.trim() ? { lastName: lastName.trim() } : {}),
        ...(isOverwrite ? { overwriteFirstTimeAdmin: true } : {}),
      },
    });
  }, [canSubmit, createUser, isOverwrite, password, trimmedEmail, trimmedUsername, firstName, lastName]);

  return (
    <div className="flex flex-col gap-4">
      <PageHeader title={t('title')} subtitle={t('subtitle')} icon={<UserPlusIcon size={18} />} noMargin />
      <Form
        ref={formRef}
        onSubmit={(e) => {
          e.preventDefault();
          handleSubmit();
        }}
        className="flex flex-col gap-4"
      >
        <UsernameInput
          label={t('username')}
          description={t('usernameDescription', {
            min: USERNAME_RULES.minLength,
            max: USERNAME_RULES.maxLength,
          })}
          validationMessages={usernameValidationMessages}
          value={username}
          onChange={setUsername}
          isRequired
        />
        <TextField value={email} onChange={setEmail} isRequired>
          <Label>{t('email')}</Label>
          <Input type="email" />
        </TextField>
        <TextField value={firstName} onChange={setFirstName} maxLength={100}>
          <Label>{t('firstName')}</Label>
          <Input autoComplete="given-name" />
        </TextField>
        <TextField value={lastName} onChange={setLastName} maxLength={100}>
          <Label>{t('lastName')}</Label>
          <Input autoComplete="family-name" />
        </TextField>
        <PasswordField
          value={password}
          onValueChange={(v) => {
            setPassword(v);
            setServerErrors([]);
          }}
          username={trimmedUsername}
          email={trimmedEmail}
          serverErrors={serverErrors}
          passwordLabel={t('password')}
          confirmationLabel={t('passwordConfirmation')}
          showConfirmation
          confirmationValue={passwordConfirmation}
          onConfirmationChange={setPasswordConfirmation}
          isRequired
          autoComplete="new-password"
          dataCyPrefix="create-admin"
        />
        <input type="submit" hidden />
      </Form>
      <Button variant="primary" onPress={handleSubmit} isPending={isPending} isDisabled={!canSubmit}>
        {isPending ? t('creating') : t('actions.create')}
      </Button>
    </div>
  );
}
