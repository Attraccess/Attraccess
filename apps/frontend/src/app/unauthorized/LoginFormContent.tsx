import { ArrowRight } from 'lucide-react';
import { FieldError, Input, Label, TextField } from '@heroui/react';
import { OneTimeCodeInput } from '../../components/OneTimeCodeInput/index';
import { Button, PasswordInput, useTranslations } from '@attraccess/plugins-frontend-ui';
import { ApiError } from '@attraccess/react-query-client';
import API_ERROR_TRANSLATIONS_DE from '../../global-translations/api-errors.de.json';
import API_ERROR_TRANSLATIONS_EN from '../../global-translations/api-errors.en.json';
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { isValidEmail } from '../../utils/email';
import { useLogin } from '../../hooks/useAuth';
import { toApiErrorNotice } from './apiErrorNotice';
import { LoginErrorAlert } from './LoginErrorAlert';
import { isRecoveryCodeComplete, RecoveryCodeField } from './RecoveryCodeField';
import en from './loginForm.en.json';
import de from './loginForm.de.json';

function getLoginErrorMessage(error: unknown): string | undefined {
  const body = (error as ApiError | null)?.body as Record<string, unknown> | undefined;
  return typeof body?.message === 'string' ? body.message : undefined;
}

/** For buttons with long labels: on narrow screens the label wraps instead of widening the page. */
const wrappingButton = 'h-auto min-h-10 max-w-full whitespace-normal py-2 md:min-h-9';

export function LoginFormContent(props: Readonly<{ onForgotPassword: () => void }>) {
  const { onForgotPassword } = props;
  const { t, tExists } = useTranslations({
    en: { ...en, api: API_ERROR_TRANSLATIONS_EN },
    de: { ...de, api: API_ERROR_TRANSLATIONS_DE },
  });

  const { mutate: login, isPending, error, reset } = useLogin();
  const [identifier, setIdentifier] = useState('');
  const [passwordValue, setPasswordValue] = useState('');
  const [challengeCredentials, setChallengeCredentials] = useState<{ username: string; password: string } | null>(null);
  // What the last attempt sent: the error card proves the account with these even after the fields are edited.
  const [submitted, setSubmitted] = useState<{ username: string; password: string } | null>(null);
  const formRef = useRef<HTMLFormElement>(null);
  const submitting = useRef(false);
  const errorMessage = getLoginErrorMessage(error);

  const [twoFactorCode, setTwoFactorCode] = useState('');
  // The user signs in with a recovery code instead of the authenticator code.
  const [useRecoveryCode, setUseRecoveryCode] = useState(false);
  const [recoveryCode, setRecoveryCode] = useState('');
  // Set when the user completes the code, so the next render submits it once without a click.
  const autoSubmitCode = useRef(false);
  const changeTwoFactorCode = useCallback(
    (value: string) => {
      // Typing over a full code replaces its last digit; each of those keystrokes must not be another attempt.
      autoSubmitCode.current = /^\d{6}$/.test(value) && !/^\d{6}$/.test(twoFactorCode);
      setTwoFactorCode(value);
    },
    [twoFactorCode],
  );
  useEffect(() => {
    if (!autoSubmitCode.current) return;
    autoSubmitCode.current = false;
    formRef.current?.requestSubmit();
  }, [twoFactorCode]);
  // Which fields were empty at the last submit; a text goes away as soon as its field is filled.
  const [missing, setMissing] = useState({ username: false, password: false });
  const usernameMissing = missing.username && !identifier.trim();
  const passwordMissing = missing.password && !passwordValue;
  // A screen reader reads the text of a field that takes the focus, but not of one that already has it.
  const [focusStayedIn, setFocusStayedIn] = useState<'username' | 'password' | null>(null);
  // The fields are disabled while a sign-in runs, which drops the focus: a failed one puts it back.
  const refocusAfterError = useRef(false);
  useEffect(() => {
    if (isPending || !refocusAfterError.current) return;
    refocusAfterError.current = false;
    const name = challengeCredentials ? (useRecoveryCode ? 'recoveryCode' : 'twoFactorCode') : 'password';
    const input = formRef.current?.querySelector<HTMLInputElement>(`input[name="${name}"]`);
    input?.focus();
    // Typing replaces the refused password.
    if (name === 'password') input?.select();
  }, [isPending, error, challengeCredentials, useRecoveryCode]);
  // Remounts the error card per attempt, so its resend field starts from the identifier just submitted.
  const [attempt, setAttempt] = useState(0);

  const codeIsComplete = useRecoveryCode ? isRecoveryCodeComplete(recoveryCode) : /^\d{6}$/.test(twoFactorCode);
  const isEmailNotVerified = errorMessage === 'UserEmailNotVerifiedException';

  const errorNotice = useMemo(
    () => (!error || errorMessage === 'TwoFactorRequired' ? null : toApiErrorNotice(error, t, tExists)),
    [error, errorMessage, t, tExists],
  );

  const changeCredentials = useCallback(() => {
    if (isPending || submitting.current) return;
    setChallengeCredentials(null);
    setTwoFactorCode('');
    setRecoveryCode('');
    setUseRecoveryCode(false);
    reset();
    formRef.current?.querySelector<HTMLInputElement>('input[name="username"]')?.focus();
  }, [isPending, reset]);

  const handleSubmit: React.FormEventHandler<HTMLFormElement> = useCallback(
    (event) => {
      event.preventDefault();
      if (isPending || submitting.current) return;
      if (challengeCredentials && !codeIsComplete) return;

      // Read actual inputs before disabling them, including password-manager autofill.
      const formData = new FormData(event.currentTarget);
      const username = formData.get('username');
      const password = formData.get('password');
      if (typeof username !== 'string' || typeof password !== 'string') return;
      if (!challengeCredentials) {
        const empty = { username: !username.trim(), password: !password };
        setMissing(empty);
        if (empty.username || empty.password) {
          // What a password manager filled in stays, and the text is about what the field holds now.
          setIdentifier(username);
          setPasswordValue(password);
          const name = empty.username ? 'username' : 'password';
          const first = event.currentTarget.querySelector<HTMLInputElement>(`input[name="${name}"]`);
          setFocusStayedIn(first === document.activeElement ? name : null);
          first?.focus();
          return;
        }
      }
      const credentials = challengeCredentials ?? { username, password };
      // Keep native autofill visible when the pending/challenge state rerenders the fields.
      setIdentifier(credentials.username);
      setPasswordValue(credentials.password);
      setSubmitted(credentials);

      setAttempt((count) => count + 1);
      submitting.current = true;
      login(
        {
          ...credentials,
          ...(challengeCredentials ? (useRecoveryCode ? { recoveryCode } : { twoFactorCode }) : {}),
          tokenLocation: 'cookie',
        },
        {
          onError: (mutationError) => {
            refocusAfterError.current = true;
            const message = getLoginErrorMessage(mutationError);
            if (message === 'TwoFactorRequired') {
              setChallengeCredentials(credentials);
            } else if (message === 'TwoFactorInvalidCode') {
              // Start the next code in an empty field. Other failures keep the code so the button can retry it.
              setTwoFactorCode('');
              setRecoveryCode('');
            } else if (
              [
                'UnkownUserOrPasswordException',
                'UserEmailNotVerifiedException',
                'LOCAL_LOGIN_FOR_SSO_FORBIDDEN',
              ].includes(message ?? '')
            ) {
              setChallengeCredentials(null);
              setTwoFactorCode('');
            }
          },
          onSuccess: () => {
            setChallengeCredentials(null);
            setIdentifier('');
            setPasswordValue('');
            setTwoFactorCode('');
            setRecoveryCode('');
            setUseRecoveryCode(false);
          },
          onSettled: () => {
            submitting.current = false;
          },
        },
      );
    },
    [login, isPending, challengeCredentials, twoFactorCode, recoveryCode, useRecoveryCode, codeIsComplete],
  );

  const arrowRight = <ArrowRight className="group-hover:translate-x-1 transition-transform" />;

  return (
    // noValidate: empty fields get a text in the app's language instead of the browser's own bubble.
    <form ref={formRef} className="space-y-6" onSubmit={handleSubmit} noValidate data-cy="login-form">
      {/* Always rendered: screen readers only announce text that appears in an existing status region. */}
      <p role="status" className="sr-only">
        {focusStayedIn === 'username' && usernameMissing && t('required.username')}
        {focusStayedIn === 'password' && passwordMissing && t('required.password')}
      </p>
      <TextField
        value={identifier}
        onChange={setIdentifier}
        isDisabled={isPending}
        isReadOnly={!!challengeCredentials}
        isInvalid={usernameMissing}
        validationBehavior="aria"
      >
        <Label>{t('username')}</Label>
        <Input
          id="username"
          name="username"
          type="text"
          required
          autoComplete="username"
          data-cy="login-form-username-input"
        />
        {usernameMissing && <FieldError>{t('required.username')}</FieldError>}
      </TextField>
      <PasswordInput
        id="password"
        name="password"
        label={t('password')}
        value={passwordValue}
        onChange={setPasswordValue}
        required
        isDisabled={isPending}
        isReadOnly={!!challengeCredentials}
        isInvalid={passwordMissing}
        validationBehavior="aria"
        errorMessage={passwordMissing ? t('required.password') : undefined}
        data-cy="login-form-password-input"
        autoComplete="current-password"
      />
      {challengeCredentials && (
        // A fieldset is as wide as its widest child unless told otherwise, which made 320px screens scroll sideways.
        <fieldset aria-label={t(useRecoveryCode ? 'recoveryCode' : 'twoFactorCode')} className="min-w-0 space-y-2">
          {useRecoveryCode ? (
            <RecoveryCodeField value={recoveryCode} onChange={setRecoveryCode} isDisabled={isPending} />
          ) : (
            <>
              <p>{t('twoFactorInstruction')}</p>
              <OneTimeCodeInput
                label={t('twoFactorCode')}
                name="twoFactorCode"
                value={twoFactorCode}
                onChange={changeTwoFactorCode}
                isDisabled={isPending}
                autoFocus
                data-cy="login-form-two-factor-input"
              />
            </>
          )}
          <div className="flex flex-wrap gap-2">
            <Button
              variant="secondary"
              className={wrappingButton}
              onPress={() => {
                setUseRecoveryCode((current) => !current);
                reset();
              }}
              isDisabled={isPending}
              data-cy="login-form-toggle-recovery-code-button"
            >
              {t(useRecoveryCode ? 'useAuthenticatorCode' : 'useRecoveryCode')}
            </Button>
            <Button variant="secondary" className={wrappingButton} onPress={changeCredentials} isDisabled={isPending}>
              {t('changeCredentials')}
            </Button>
          </div>
        </fieldset>
      )}
      {errorNotice && (
        <LoginErrorAlert
          key={attempt}
          title={errorNotice.title}
          description={errorNotice.description}
          isEmailNotVerified={isEmailNotVerified}
          identifier={submitted?.username ?? identifier}
          password={submitted?.password ?? passwordValue}
          // The old address no longer signs in, so an email identifier follows the change.
          onEmailChanged={(newEmail) => {
            const follow = (current: string) => (isValidEmail(current.trim()) ? newEmail : current);
            setIdentifier(follow);
            setSubmitted((current) => current && { ...current, username: follow(current.username) });
          }}
        />
      )}
      <div className="flex items-center justify-between">
        <Button
          variant="secondary"
          onPress={onForgotPassword}
          isDisabled={isPending}
          data-cy="login-form-forgot-password-button"
        >
          {t('forgotPassword')}
        </Button>
      </div>
      <Button
        variant="primary"
        type="submit"
        className="w-full"
        isPending={isPending}
        isDisabled={isPending || (!!challengeCredentials && !codeIsComplete)}
        data-cy="login-form-sign-in-button"
      >
        {challengeCredentials ? t('verifyCode') : t('signInButton')}
        {arrowRight}
      </Button>
    </form>
  );
}
