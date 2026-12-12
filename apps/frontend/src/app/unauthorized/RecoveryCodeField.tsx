import { Description, Input, Label, TextField } from '@heroui/react';
import { useTranslations } from '@attraccess/plugins-frontend-ui';
import en from './loginForm.en.json';
import de from './loginForm.de.json';

/** A recovery code is ten characters; spaces and hyphens are ignored (the server does the same). */
const RECOVERY_CODE_LENGTH = 10;

export function isRecoveryCodeComplete(value: string): boolean {
  return value.replace(/[\s-]+/g, '').length === RECOVERY_CODE_LENGTH;
}

interface RecoveryCodeFieldProps {
  value: string;
  onChange: (value: string) => void;
  isDisabled?: boolean;
}

/** The sign-in field for a single-use recovery code (XXXXX-XXXXX) in place of the authenticator code. */
export function RecoveryCodeField({ value, onChange, isDisabled }: Readonly<RecoveryCodeFieldProps>) {
  const { t } = useTranslations({ en, de });
  return (
    <TextField value={value} onChange={onChange} isDisabled={isDisabled} autoFocus>
      <Label>{t('recoveryCode')}</Label>
      <Input
        name="recoveryCode"
        autoComplete="off"
        autoCapitalize="characters"
        spellCheck={false}
        placeholder="XXXXX-XXXXX"
        data-cy="login-form-recovery-code-input"
      />
      <Description>{t('recoveryCodeHelp')}</Description>
    </TextField>
  );
}
