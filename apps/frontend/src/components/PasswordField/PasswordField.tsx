import React, { useCallback, useMemo, useState } from 'react';
import { Button } from '@heroui/react';
import { Wand2 } from 'lucide-react';
import { PasswordInput, useTranslations } from '@attraccess/plugins-frontend-ui';
import { PasswordPolicyHints, generateStrongPassword } from '../PasswordPolicyHints';
import { useToastMessage } from '../toastProvider';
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
  showGenerator?: boolean;
  isRequired?: boolean;
  autoComplete?: 'new-password' | 'current-password';
  dataCyPrefix?: string;
  hintsHidden?: boolean;
  /** Says below the button that a password was generated, where a toast would cover other controls. */
  showsGeneratedInline?: boolean;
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
    showGenerator = true,
    isRequired = false,
    autoComplete = 'new-password',
    dataCyPrefix,
    hintsHidden = false,
    showsGeneratedInline = false,
  } = props;
  const showConfirmation = props.showConfirmation === true;
  const confirmationValue = showConfirmation ? props.confirmationValue : '';
  const onConfirmationChange = showConfirmation ? props.onConfirmationChange : undefined;
  const confirmationLabel = showConfirmation ? props.confirmationLabel : undefined;
  const { t } = useTranslations({ en, de });
  const toast = useToastMessage();

  const [generatedNotice, setGeneratedNotice] = useState<{ password: string; text: string } | null>(null);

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

  const handleGenerate = useCallback(async () => {
    const generated = generateStrongPassword({
      length: Math.max(20, effectivePolicy.minLength + 4),
      requireUppercase: effectivePolicy.requireUppercase,
      requireLowercase: effectivePolicy.requireLowercase,
      requireDigit: effectivePolicy.requireDigit,
      requireSpecial: effectivePolicy.requireSpecial,
    });
    onValueChange(generated);
    if (showConfirmation && onConfirmationChange) {
      onConfirmationChange(generated);
    }
    const notify = (text: string) => {
      if (showsGeneratedInline) setGeneratedNotice({ password: generated, text });
      else toast.success({ title: text });
    };
    try {
      if (typeof navigator !== 'undefined' && navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(generated);
        notify(t('generatedCopied'));
      } else {
        notify(t('generated'));
      }
    } catch {
      notify(t('generated'));
    }
  }, [effectivePolicy, onValueChange, onConfirmationChange, showConfirmation, showsGeneratedInline, toast, t]);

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

      {showGenerator && (
        <Button
          variant="outline"
          onPress={handleGenerate}
          data-cy={cy('generate-password-button')}
          type="button"
          fullWidth
        >
          <Wand2 className="h-4 w-4" />
          {t('generate')}
        </Button>
      )}

      {showsGeneratedInline && (
        <div role="status" className="text-sm text-muted empty:hidden">
          {generatedNotice?.password === value ? generatedNotice.text : null}
        </div>
      )}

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
