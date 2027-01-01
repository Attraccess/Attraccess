import { useEffect, useMemo, useRef, useState } from 'react';
import { FieldError, Form, TextField, Label, Input } from '@heroui/react';
import { Button, useTranslations } from '@attraccess/plugins-frontend-ui';
import { useQueryClient } from '@tanstack/react-query';
import {
  type ApiError,
  useCreateOneUser,
  UseFindManyKeyFn,
  UseGetFirstTimeSetupStatusKeyFn,
  AuthenticationType,
  type FirstTimeSetupStatusDto,
  useGetPublicPasswordPolicy,
} from '@attraccess/react-query-client';
import { ApiErrorAlert } from '../../../../components/ApiErrorAlert';
import { FALLBACK_PUBLIC_POLICY, PasswordField } from '../../../../components/PasswordField';
import { UsernameInput, USERNAME_RULES, useUsernameValidation } from '../../../../components/UsernameInput';
import { checkPasswordLocally } from '../../../../components/PasswordPolicyHints';
import { type PolicyError, type PublicPasswordPolicy } from '@attraccess/shared';
import { extractPolicyErrors } from '../../../../utils/policyErrors';
import { isSetupClosedError } from '../../../../utils/apiError';
import en from './en.json';
import de from './de.json';

/** How long a new administrator waits for the answer whether one exists already. */
const STATUS_CHECK_TIMEOUT_MS = 3_000;

export type CreateAdminStepProps = {
  onSuccess?: () => void;
  /** An administrator exists: the new details replace it. */
  isOverwrite?: boolean;
  /** Someone else created the administrator, or the setup is done. */
  onSetupClosed?: () => void;
};

export function CreateAdminStep({ onSuccess, isOverwrite, onSetupClosed }: CreateAdminStepProps) {
  const { t, language } = useTranslations({ en, de });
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

  const { data: policyData } = useGetPublicPasswordPolicy();
  const policy = (policyData as PublicPasswordPolicy | undefined) ?? FALLBACK_PUBLIC_POLICY;
  const meetsPolicy = useMemo(
    () => checkPasswordLocally(password, policy, { username: trimmedUsername, email: trimmedEmail }).ok,
    [password, policy, trimmedUsername, trimmedEmail],
  );

  const canSubmit = useMemo(
    () =>
      isUsernameValid &&
      !!trimmedEmail &&
      password.length > 0 &&
      passwordConfirmation.length > 0 &&
      !passwordsDontMatch &&
      meetsPolicy,
    [isUsernameValid, trimmedEmail, password, passwordConfirmation, passwordsDontMatch, meetsPolicy],
  );

  /** An administrator that appears can be our own: the request is running, or its answer was lost. */
  const mayBeOwnAdmin = useRef(false);
  const wasOverwrite = useRef(isOverwrite);
  // This form creates an administrator. It must not turn into one that replaces an administrator created elsewhere.
  useEffect(() => {
    const hasAppeared = isOverwrite && !wasOverwrite.current;
    wasOverwrite.current = isOverwrite;
    if (hasAppeared && !mayBeOwnAdmin.current) onSetupClosed?.();
  }, [isOverwrite, onSetupClosed]);

  const statusKey = UseGetFirstTimeSetupStatusKeyFn();
  const {
    mutate: createUser,
    isPending,
    error,
  } = useCreateOneUser(undefined, {
    onSuccess: async () => {
      queryClient.invalidateQueries({ queryKey: UseFindManyKeyFn() });
      // Known at once, so the next step opens unlocked. A status from before the account must not arrive after this.
      await queryClient.cancelQueries({ queryKey: statusKey });
      queryClient.setQueryData<FirstTimeSetupStatusDto>(
        statusKey,
        (status) =>
          status && { ...status, stepsCompleted: { ...status.stepsCompleted, admin: true, adminEmailVerified: false } },
      );
      queryClient.invalidateQueries({ queryKey: statusKey });
      setServerErrors([]);
      onSuccess?.();
    },
    onError: (refusal) => {
      const { status } = refusal as Partial<ApiError>;
      if (status && status >= 400 && status < 500) mayBeOwnAdmin.current = false;
      setServerErrors(extractPolicyErrors(refusal) ?? []);
      if (isSetupClosedError(refusal)) {
        onSetupClosed?.();
        return;
      }
      // The answer may have been lost in a restart: when the account exists after all, the next try corrects it.
      const failedAt = Date.now();
      // Not awaited: the error shows at once.
      void queryClient.invalidateQueries({ queryKey: statusKey }).then(() => {
        const latest = queryClient.getQueryState<FirstTimeSetupStatusDto>(statusKey);
        const isCurrent = !!latest && latest.dataUpdatedAt >= failedAt;
        if (isCurrent && !latest.data?.stepsCompleted.admin) mayBeOwnAdmin.current = false;
      });
    },
  });
  const [isCheckingStatus, setIsCheckingStatus] = useState(false);

  /** Without a correction the API would register a second account beside an administrator created elsewhere. */
  const isAdminMissing = async () => {
    setIsCheckingStatus(true);
    await Promise.race([
      queryClient.refetchQueries({ queryKey: statusKey }),
      new Promise((resolve) => setTimeout(resolve, STATUS_CHECK_TIMEOUT_MS)),
    ]);
    setIsCheckingStatus(false);
    return !queryClient.getQueryData<FirstTimeSetupStatusDto>(statusKey)?.stepsCompleted.admin;
  };
  const isBusy = isPending || isCheckingStatus;

  const handleSubmit = async () => {
    if (isBusy || !formRef.current?.checkValidity() || !canSubmit) return;
    setServerErrors([]);
    const hasAdmin = isOverwrite || !(await isAdminMissing());
    if (hasAdmin && !isOverwrite && !mayBeOwnAdmin.current) {
      onSetupClosed?.();
      return;
    }
    mayBeOwnAdmin.current = true;
    createUser({
      body: {
        username: trimmedUsername,
        email: trimmedEmail,
        password,
        strategy: AuthenticationType.LOCAL_PASSWORD,
        locale: language,
        ...(firstName.trim() ? { firstName: firstName.trim() } : {}),
        ...(lastName.trim() ? { lastName: lastName.trim() } : {}),
        ...(hasAdmin ? { overwriteFirstTimeAdmin: true } : {}),
      },
    });
  };

  return (
    <div className="flex flex-col gap-4">
      <p className="text-sm text-muted">{t('subtitle')}</p>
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
          autoComplete="username"
          isRequired
        />
        <TextField value={email} onChange={setEmail} isRequired>
          <Label>{t('email')}</Label>
          <Input type="email" autoComplete="email" />
          <FieldError>{t('emailInvalid')}</FieldError>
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
          policy={policy}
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
      {!!error && !extractPolicyErrors(error) && <ApiErrorAlert error={error} />}
      <Button variant="primary" onPress={handleSubmit} isPending={isBusy} isDisabled={!canSubmit}>
        {isBusy ? t('creating') : t('actions.create')}
      </Button>
    </div>
  );
}
