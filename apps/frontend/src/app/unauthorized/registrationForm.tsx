import { ArrowRight } from 'lucide-react';
import { FieldError, Input, Label, TextField } from '@heroui/react';
import { UsernameInput, USERNAME_RULES, useUsernameValidation } from '../../components/UsernameInput/index';
import { FALLBACK_PUBLIC_POLICY, PasswordField } from '../../components/PasswordField/index';
import { checkPasswordLocally } from '../../components/PasswordPolicyHints';
import React, { ReactNode, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Button, useTranslations } from '@attraccess/plugins-frontend-ui';
import en from './registrationForm.en.json';
import de from './registrationForm.de.json';
import {
  useCreateOneUser,
  useFindManyKey,
  useGetPublicPasswordPolicy,
  AuthenticationType,
} from '@attraccess/react-query-client';
import { useQueryClient } from '@tanstack/react-query';
import API_ERROR_TRANSLATIONS_DE from '../../global-translations/api-errors.de.json';
import API_ERROR_TRANSLATIONS_EN from '../../global-translations/api-errors.en.json';
import type { PublicPasswordPolicy } from '@attraccess/shared';
import { useAfterPress } from '../../hooks/useAfterPress';
import { isValidEmail } from '../../utils/email';
import { RegistrationConfirmation } from './RegistrationConfirmation';
import { RegistrationErrorAlert } from './RegistrationErrorAlert';
import { RegistrationFailure, toRegistrationFailure } from './registrationFailure';
import { SignedOutLink } from './SignedOutLink';
import { useReturnPath } from './useReturnPath';

export interface RegisterFormProps {
  /** The other ways to create an account, below the button. */
  alternatives?: ReactNode;
}

export function RegistrationForm({ alternatives }: Readonly<RegisterFormProps>) {
  const returnTo = useReturnPath();
  const { t, language } = useTranslations({
    en: {
      ...en,
      api: API_ERROR_TRANSLATIONS_EN,
    },
    de: {
      ...de,
      api: API_ERROR_TRANSLATIONS_DE,
    },
  });

  const queryClient = useQueryClient();
  // Held in memory only: the confirmation screen needs them to prove the account when the address is changed.
  const [registered, setRegistered] = useState<{ email: string; username: string; password: string } | null>(null);
  // What the request was sent with: the fields stay editable while it runs.
  const submitted = useRef<{ email: string; username: string; password: string } | null>(null);
  const hasTypedSinceSubmit = useRef(false);
  // Set at once, unlike isPending: a double tap on the button must not send the account twice.
  const isSubmitting = useRef(false);

  const [username, setUsername] = useState<string>('');
  const [email, setEmail] = useState<string>('');
  const [firstName, setFirstName] = useState<string>('');
  const [lastName, setLastName] = useState<string>('');
  const [password, setPassword] = useState<string>('');
  const [passwordConfirmation, setPasswordConfirmation] = useState<string>('');
  const [leftEmailInvalid, setLeftEmailInvalid] = useState(false);
  const afterPress = useAfterPress();
  // Why the last attempt failed, until its field changes or the next attempt. A new object per failed attempt.
  const [failure, setFailure] = useState<(RegistrationFailure & { takesFocus: boolean; isAnnounced: boolean }) | null>(
    null,
  );
  const clearFailureAt = (at: RegistrationFailure['at']) =>
    setFailure((current) => (current?.at === at ? null : current));
  const usernameRef = useRef<HTMLDivElement>(null);
  const emailRef = useRef<HTMLDivElement>(null);
  const passwordRef = useRef<HTMLDivElement>(null);
  const generalErrorRef = useRef<HTMLDivElement>(null);

  // On a phone the fields are far above the button: without this, nothing would seem to happen.
  useEffect(() => {
    if (!failure?.takesFocus) return;
    const target = { username: usernameRef, email: emailRef, password: passwordRef, form: generalErrorRef }[failure.at];
    // Not for a rejected password: its message is further down, and the keyboard could cover it.
    if (failure.at !== 'password') target.current?.querySelector('input')?.focus({ preventScroll: true });
    target.current?.scrollIntoView({ block: 'center' });
  }, [failure]);

  const { data: policyData } = useGetPublicPasswordPolicy();
  const policy = useMemo<PublicPasswordPolicy>(
    () => (policyData as PublicPasswordPolicy | undefined) ?? FALLBACK_PUBLIC_POLICY,
    [policyData],
  );

  const passwordsDontMatch = useMemo(() => {
    if (!password || !passwordConfirmation) {
      return false;
    }
    return password !== passwordConfirmation;
  }, [password, passwordConfirmation]);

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
  const isEmailValid = isValidEmail(trimmedEmail);
  const emailError =
    leftEmailInvalid && !!trimmedEmail && !isEmailValid
      ? 'invalidEmail'
      : failure?.at === 'email'
        ? failure.key
        : undefined;
  const usernameError = failure?.at === 'username' ? failure.key : undefined;

  const localPolicyResult = useMemo(
    () => checkPasswordLocally(password, policy, { username: trimmedUsername, email: trimmedEmail }),
    [password, policy, trimmedUsername, trimmedEmail],
  );

  const canSubmit = useMemo(
    () =>
      isUsernameValid &&
      isEmailValid &&
      password.length > 0 &&
      passwordConfirmation.length > 0 &&
      !passwordsDontMatch &&
      localPolicyResult.ok,
    [isUsernameValid, isEmailValid, password, passwordConfirmation, passwordsDontMatch, localPolicyResult.ok],
  );

  const { mutate: createUserMutate, isPending } = useCreateOneUser(undefined, {
    // Offline, the request fails at once and says so, instead of waiting for a connection without a word.
    networkMode: 'always',
    onSuccess: () => {
      isSubmitting.current = false;
      queryClient.invalidateQueries({
        queryKey: [useFindManyKey],
      });
      setRegistered(submitted.current);
    },
    onError: (error) => {
      isSubmitting.current = false;
      const next = toRegistrationFailure(error);
      // The fields stay editable while the request runs. An answer about an older value says nothing about the new one,
      // and whoever is typing keeps the focus.
      const current = { username: trimmedUsername, email: trimmedEmail, password };
      if (next.at !== 'form' && submitted.current?.[next.at] !== current[next.at]) return;
      const takesFocus = !hasTypedSinceSubmit.current;
      // A screen reader reads the message of a field that takes the focus, but not of one that already has it.
      const field = { username: usernameRef, email: emailRef, password: null, form: null }[next.at]?.current;
      setFailure({
        ...next,
        takesFocus,
        isAnnounced: !!field && (!takesFocus || field.contains(document.activeElement)),
      });
    },
  });

  const handleSubmit: React.FormEventHandler = useCallback(
    async (event) => {
      event.preventDefault();
      if (!canSubmit || isSubmitting.current) {
        return;
      }
      isSubmitting.current = true;
      setFailure(null);
      hasTypedSinceSubmit.current = false;
      submitted.current = { email: trimmedEmail, username: trimmedUsername, password };
      createUserMutate({
        body: {
          username: trimmedUsername,
          password,
          email: trimmedEmail,
          strategy: AuthenticationType.LOCAL_PASSWORD,
          // The account and its confirmation email are in the language this page is shown in.
          locale: language,
          ...(firstName.trim() ? { firstName: firstName.trim() } : {}),
          ...(lastName.trim() ? { lastName: lastName.trim() } : {}),
        },
      });
    },
    [canSubmit, createUserMutate, password, trimmedEmail, trimmedUsername, firstName, lastName, language],
  );

  if (registered) {
    return <RegistrationConfirmation {...registered} />;
  }

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-3xl font-bold">{t('title')}</h1>
        <p className="mt-2 text-muted">
          {t('hasAccount')}{' '}
          <SignedOutLink to={returnTo} data-cy="registration-form-sign-in-button">
            {t('signInButton')}
          </SignedOutLink>
        </p>
      </div>

      {/* noValidate: every rule is explained at its field, and a shown server error must not block the next attempt. */}
      <form
        className="space-y-6"
        noValidate
        onSubmit={handleSubmit}
        onInput={() => {
          hasTypedSinceSubmit.current = true;
        }}
        data-cy="registration-form"
      >
        {/* Always rendered: screen readers only announce text that appears in an existing status region. */}
        <p role="status" className="sr-only">
          {failure?.isAnnounced && 'key' in failure && t(failure.key)}
        </p>
        <UsernameInput
          id="username"
          name="username"
          label={t('username')}
          description={t('usernameDescription', {
            min: USERNAME_RULES.minLength,
            max: USERNAME_RULES.maxLength,
          })}
          validationMessages={usernameValidationMessages}
          value={username}
          onChange={(value) => {
            setUsername(value);
            clearFailureAt('username');
          }}
          errorMessage={usernameError && t(usernameError)}
          autoComplete="username"
          ref={usernameRef}
          data-cy="registration-form-username-input"
          isRequired
        />

        <TextField
          ref={emailRef}
          isRequired
          value={email}
          onChange={(value) => {
            setEmail(value);
            clearFailureAt('email');
            if (!value.trim() || isValidEmail(value.trim())) setLeftEmailInvalid(false);
          }}
          onBlur={() => afterPress(() => setLeftEmailInvalid(!!trimmedEmail && !isEmailValid))}
          isInvalid={!!emailError}
        >
          <Label>{t('email')}</Label>
          <Input
            id="email"
            name="email"
            type="email"
            autoComplete="email"
            required
            data-cy="registration-form-email-input"
          />
          {emailError && <FieldError>{t(emailError)}</FieldError>}
        </TextField>

        <TextField value={firstName} onChange={setFirstName} maxLength={100}>
          <Label>{t('firstName')}</Label>
          <Input
            id="firstName"
            name="firstName"
            autoComplete="given-name"
            data-cy="registration-form-first-name-input"
          />
        </TextField>

        <TextField value={lastName} onChange={setLastName} maxLength={100}>
          <Label>{t('lastName')}</Label>
          <Input id="lastName" name="lastName" autoComplete="family-name" data-cy="registration-form-last-name-input" />
        </TextField>

        <div ref={passwordRef}>
          <PasswordField
            value={password}
            onValueChange={(v) => {
              setPassword(v);
              clearFailureAt('password');
            }}
            username={trimmedUsername}
            email={trimmedEmail}
            policy={policy}
            serverErrors={failure?.at === 'password' ? failure.policyErrors : undefined}
            passwordLabel={t('password')}
            confirmationLabel={t('passwordConfirmation')}
            showConfirmation
            confirmationValue={passwordConfirmation}
            onConfirmationChange={setPasswordConfirmation}
            isRequired
            autoComplete="new-password"
            dataCyPrefix="registration-form"
          />
        </div>

        {failure?.at === 'form' && (
          <div ref={generalErrorRef}>
            <RegistrationErrorAlert error={failure.error} />
          </div>
        )}

        <Button
          variant="primary"
          className="w-full"
          type="submit"
          isPending={isPending}
          isDisabled={!canSubmit}
          data-cy="registration-form-create-account-button"
        >
          {t('createAccountButton')}
          <ArrowRight className="group-hover:translate-x-1 transition-transform" />
        </Button>
      </form>
      {alternatives}
    </div>
  );
}
