import { ArrowRight } from 'lucide-react';
import { FieldError, Input, Label, TextField } from '@heroui/react';
import { OneTimeCodeInput } from '../../components/OneTimeCodeInput/index';
import { Button, PasswordInput, useTranslations } from '@attraccess/plugins-frontend-ui';
import { ApiError } from '@attraccess/react-query-client';
import API_ERROR_TRANSLATIONS_DE from '../../global-translations/api-errors.de.json';
import API_ERROR_TRANSLATIONS_EN from '../../global-translations/api-errors.en.json';
import React, { ReactNode, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { isValidEmail } from '../../utils/email';
import { useLogin } from '../../hooks/useAuth';
import { toApiErrorNotice } from './apiErrorNotice';
import { LoginErrorAlert } from './LoginErrorAlert';
import { isRecoveryCodeComplete, RecoveryCodeField } from './RecoveryCodeField';
import { LoginFormHeader } from './LoginFormHeader';
import { SignedOutLink } from './SignedOutLink';
import { FORGOT_PASSWORD_PATH } from './returnPath';
import { useReturnPath } from './useReturnPath';
import { useSignInMemory } from './useSignInMemory';
import en from './loginForm.en.json';
import de from './loginForm.de.json';

export interface LoginFormProps {
  /** Opens "Forgot password" in place, for the kiosk, which has no links out. Otherwise it is a link to its page. */
  onForgotPassword?: () => void;
  /** Shown under the heading, above the fields. */
  notices?: ReactNode;
  /** The other ways to sign in, below the "Sign in" button. */
  alternatives?: ReactNode;
  /** The offer to create an account, at the end. */
  signup?: ReactNode;
}

function getLoginErrorMessage(error: unknown): string | undefined {
  const body = (error as ApiError | null)?.body as Record<string, unknown> | undefined;
  return typeof body?.message === 'string' ? body.message : undefined;
}

export function LoginForm({ onForgotPassword, notices, alternatives, signup }: Readonly<LoginFormProps>) {
  const returnTo = useReturnPath();
  const { t, tExists } = useTranslations({
    en: { ...en, api: API_ERROR_TRANSLATIONS_EN },
    de: { ...de, api: API_ERROR_TRANSLATIONS_DE },
  });

  const { mutate: login, isPending, error, reset } = useLogin();
  const { identifier, setIdentifier } = useSignInMemory();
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
  // Step one also holds a code field that only a password manager finds. Filling it shows it.
  const [codeFilled, setCodeFilled] = useState(false);
  const fillTwoFactorCode = useCallback((value: string) => {
    setTwoFactorCode(value);
    if (value) setCodeFilled(true);
  }, []);
  const clearTwoFactorCode = useCallback(() => {
    setTwoFactorCode('');
    setCodeFilled(false);
  }, []);
  // A filled code belongs to one account. Someone typing another name drops it; a password manager filling the
  // fields sends no `inputType`, so its fill order does not matter.
  const dropCodeOnTyping = useCallback(
    (event: React.FormEvent<HTMLInputElement>) => {
      const { inputType } = event.nativeEvent as InputEvent;
      if (/^(insertText|insertFromPaste|delete)/.test(inputType ?? '')) clearTwoFactorCode();
    },
    [clearTwoFactorCode],
  );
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
  // "Back to sign in" leaves the two-factor step: the fields are hidden until the next render.
  const focusIdentifier = useRef(false);
  useEffect(() => {
    if (challengeCredentials || !focusIdentifier.current) return;
    focusIdentifier.current = false;
    formRef.current?.querySelector<HTMLInputElement>('input[name="username"]')?.focus();
  }, [challengeCredentials]);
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
    clearTwoFactorCode();
    setRecoveryCode('');
    setUseRecoveryCode(false);
    reset();
    focusIdentifier.current = true;
  }, [isPending, reset, clearTwoFactorCode]);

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
      // Only a whole code goes along with step one; anything else leaves the two steps as they are.
      const filled = formData.get('twoFactorCode');
      const filledCode = !challengeCredentials && typeof filled === 'string' && /^\d{6}$/.test(filled) ? filled : null;
      if (filledCode) fillTwoFactorCode(filledCode);
      // Keep native autofill visible when the pending/challenge state rerenders the fields.
      setIdentifier(credentials.username);
      setPasswordValue(credentials.password);
      setSubmitted(credentials);

      setAttempt((count) => count + 1);
      submitting.current = true;
      login(
        {
          ...credentials,
          ...(challengeCredentials
            ? useRecoveryCode
              ? { recoveryCode }
              : { twoFactorCode }
            : filledCode
              ? { twoFactorCode: filledCode }
              : {}),
          tokenLocation: 'cookie',
        },
        {
          onError: (mutationError) => {
            refocusAfterError.current = true;
            const message = getLoginErrorMessage(mutationError);
            if (message === 'TwoFactorRequired') {
              clearTwoFactorCode();
              setChallengeCredentials(credentials);
            } else if (message === 'TwoFactorInvalidCode') {
              // The password was accepted: a code refused in step one is asked for again in step two.
              if (filledCode) setChallengeCredentials(credentials);
              // Start the next code in an empty field. Other failures keep the code so the button can retry it.
              clearTwoFactorCode();
              setRecoveryCode('');
            } else if (
              [
                'UnkownUserOrPasswordException',
                'UserEmailNotVerifiedException',
                'LOCAL_LOGIN_FOR_SSO_FORBIDDEN',
              ].includes(message ?? '')
            ) {
              setChallengeCredentials(null);
              clearTwoFactorCode();
            }
          },
          onSuccess: () => {
            setChallengeCredentials(null);
            setIdentifier('');
            setPasswordValue('');
            clearTwoFactorCode();
            setRecoveryCode('');
            setUseRecoveryCode(false);
          },
          onSettled: () => {
            submitting.current = false;
          },
        },
      );
    },
    [
      login,
      isPending,
      challengeCredentials,
      twoFactorCode,
      recoveryCode,
      useRecoveryCode,
      codeIsComplete,
      setIdentifier,
      fillTwoFactorCode,
      clearTwoFactorCode,
    ],
  );

  const arrowRight = <ArrowRight className="group-hover:translate-x-1 transition-transform" />;

  const isEmailLogin = isValidEmail((submitted?.username ?? identifier).trim());

  return (
    <div className="space-y-6" data-cy="sign-in">
      <LoginFormHeader signingInAs={challengeCredentials?.username} />
      {/* Kept mounted in the two-factor step: a dismissible notice must not lose its state. */}
      <div className="space-y-6 empty:hidden" hidden={!!challengeCredentials}>
        {notices}
      </div>
      {/* noValidate: empty fields get a text in the app's language instead of the browser's own bubble. */}
      <form ref={formRef} className="space-y-6" onSubmit={handleSubmit} noValidate data-cy="login-form">
        {/* Always rendered: screen readers only announce text that appears in an existing status region. */}
        <p role="status" className="sr-only">
          {focusStayedIn === 'username' && usernameMissing && t('required.username')}
          {focusStayedIn === 'password' && passwordMissing && t('required.password')}
          {!challengeCredentials && codeFilled && t('twoFactorFilled')}
        </p>
        {errorNotice && (
          <LoginErrorAlert
            key={attempt}
            title={errorNotice.title}
            description={
              isEmailNotVerified
                ? [t('emailNotVerified.description'), !isEmailLogin && t('emailNotVerified.toAccountAddress')]
                    .filter(Boolean)
                    .join(' ')
                : errorNotice.description
            }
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
        {/* Hidden, not removed, in the two-factor step: password managers save what the form holds. */}
        <div className="space-y-6" hidden={!!challengeCredentials}>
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
              onInput={dropCodeOnTyping}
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
          {/* Gone in the two-factor step, which has its own code field of the same name. */}
          {!challengeCredentials && (
            <OneTimeCodeInput
              label={t('twoFactorCode')}
              id="twoFactorCode"
              name="twoFactorCode"
              value={twoFactorCode}
              onChange={fillTwoFactorCode}
              isConcealed={!codeFilled}
              isDisabled={isPending}
              pasteTransformer={(pasted) => pasted.replace(/[\s-]/g, '')}
              data-cy="login-form-filled-two-factor-input"
            />
          )}
          {/* Its left side stays empty: the concealed code field floats there. */}
          <div className="flex justify-end">
            {onForgotPassword ? (
              <SignedOutLink
                onPress={onForgotPassword}
                isDisabled={isPending}
                data-cy="login-form-forgot-password-button"
              >
                {t('forgotPassword')}
              </SignedOutLink>
            ) : (
              <SignedOutLink to={FORGOT_PASSWORD_PATH} state={{ returnTo }} data-cy="login-form-forgot-password-button">
                {t('forgotPassword')}
              </SignedOutLink>
            )}
          </div>
        </div>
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
                  // Authenticator apps show the code as "123 456", and a copy may carry the space with it.
                  pasteTransformer={(pasted) => pasted.replace(/[\s-]/g, '')}
                  data-cy="login-form-two-factor-input"
                />
              </>
            )}
          </fieldset>
        )}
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
        {challengeCredentials && (
          <div className="flex flex-col items-center gap-3 text-center">
            <SignedOutLink
              onPress={() => {
                setUseRecoveryCode((current) => !current);
                reset();
              }}
              isDisabled={isPending}
              data-cy="login-form-toggle-recovery-code-button"
            >
              {t(useRecoveryCode ? 'useAuthenticatorCode' : 'useRecoveryCode')}
            </SignedOutLink>
            <SignedOutLink onPress={changeCredentials} isDisabled={isPending} data-cy="login-form-back-button">
              {t('backToSignIn')}
            </SignedOutLink>
          </div>
        )}
      </form>
      <div className="space-y-6 empty:hidden" hidden={!!challengeCredentials}>
        {alternatives}
        {signup}
      </div>
    </div>
  );
}
