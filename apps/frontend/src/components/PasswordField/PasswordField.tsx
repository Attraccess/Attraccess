import React, { useMemo } from 'react';
import { PasswordInput, useTranslations } from '@attraccess/plugins-frontend-ui';
import { PasswordPolicyHints } from '../PasswordPolicyHints';
import { useGetPublicPasswordPolicy } from '@attraccess/react-query-client';
import { PolicyError, PublicPasswordPolicy } from '@attraccess/shared';
import en from './PasswordField.en.json';
import de from './PasswordField.de.json';

export const FALLBACK_PUBLIC_POLICY: PublicPasswordPolicy = {
  minLength: 12,
  maxLength: 128,
  allowAllUnicode: true,
  requireUppercase: false,
  requireLowercase: false,
  requireDigit: false,
  requireSpecial: false,
  minZxcvbnScore: 3,
};

interface BasePasswordFieldProps {
  value: string;
  onValueChange: (value: string) => void;
  username?: string;
  email?: string;
  policy?: PublicPasswordPolicy;
  serverErrors?: PolicyError[];
  passwordLabel?: string;
  isRequired?: boolean;
  autoComplete?: 'new-password' | 'current-password';
  dataCyPrefix?: string;
  hintsHidden?: boolean;
}

interface PasswordFieldWithoutConfirmation {
  showConfirmation?: false;
  confirmationValue?: never;
  onConfirmationChange?: never;
  confirmationLabel?: never;
}

interface PasswordFieldWithConfirmation {
  showConfirmation: true;
  confirmationValue: string;
  onConfirmationChange: (value: string) => void;
  confirmationLabel?: string;
}

export type PasswordFieldProps = BasePasswordFieldProps &
  (PasswordFieldWithoutConfirmation | PasswordFieldWithConfirmation);

export function PasswordField(props: PasswordFieldProps) {
  const {
    value,
    onValueChange,
    username = '',
    email = '',
    policy,
    serverErrors,
    passwordLabel,
    isRequired = false,
    autoComplete = 'new-password',
    dataCyPrefix,
    hintsHidden = false,
  } = props;
  const showConfirmation = props.showConfirmation === true;
  const confirmationValue = showConfirmation ? props.confirmationValue : '';
  const onConfirmationChange = showConfirmation ? props.onConfirmationChange : undefined;
  const confirmationLabel = showConfirmation ? props.confirmationLabel : undefined;
  const { t } = useTranslations({ en, de });

  const { data: fetchedPolicy } = useGetPublicPasswordPolicy({}, undefined, {
    enabled: !policy,
  });

  const effectivePolicy: PublicPasswordPolicy = useMemo(
    () => policy ?? (fetchedPolicy as PublicPasswordPolicy | undefined) ?? FALLBACK_PUBLIC_POLICY,
    [policy, fetchedPolicy],
  );

  const passwordsMismatch = useMemo(() => {
    if (!showConfirmation || !value || !confirmationValue) {
      return false;
    }
    return value !== confirmationValue;
  }, [showConfirmation, value, confirmationValue]);

  const cy = (suffix: string) => (dataCyPrefix ? `${dataCyPrefix}-${suffix}` : undefined);

  return (
    <div className="flex flex-col gap-3" data-cy={cy('password-field')}>
      <PasswordInput
        label={passwordLabel ?? t('passwordLabel')}
        value={value}
        onValueChange={onValueChange}
        autoComplete={autoComplete}
        isRequired={isRequired}
        required={isRequired}
        data-cy={cy('password-input')}
      />

      {!hintsHidden && (
        <PasswordPolicyHints
          password={value}
          username={username}
          email={email}
          policy={effectivePolicy}
          serverErrors={serverErrors}
        />
      )}

      {showConfirmation && (
        <PasswordInput
          label={confirmationLabel ?? t('confirmLabel')}
          value={confirmationValue}
          onValueChange={onConfirmationChange}
          autoComplete={autoComplete}
          isRequired={isRequired}
          required={isRequired}
          data-cy={cy('password-confirmation-input')}
          validate={() => (passwordsMismatch ? t('passwordsDoNotMatch') : true)}
          isInvalid={passwordsMismatch}
          errorMessage={passwordsMismatch ? t('passwordsDoNotMatch') : undefined}
        />
      )}
    </div>
  );
}
