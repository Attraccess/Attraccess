import { PasswordInput, useTranslations } from '@attraccess/plugins-frontend-ui';
import { OneTimeCodeInput } from '../../../components/OneTimeCodeInput';
import de from './de.json';
import en from './en.json';

interface CurrentPasswordFieldsProps {
  currentPassword: string;
  onCurrentPasswordChange: (password: string) => void;
  /** Whether the account uses an authenticator app. */
  twoFactorCodeRequired: boolean;
  twoFactorCode: string;
  onTwoFactorCodeChange: (code: string) => void;
  /** Marks the password as required, next to other fields that carry the mark. */
  isRequired?: boolean;
  dataCyPrefix: string;
}

/** The current password, and the authenticator code when the account uses one. */
export function CurrentPasswordFields(props: Readonly<CurrentPasswordFieldsProps>) {
  const { t } = useTranslations({ en, de });

  return (
    <>
      <PasswordInput
        label={t('password.label')}
        value={props.currentPassword}
        onValueChange={props.onCurrentPasswordChange}
        autoComplete="current-password"
        isRequired={props.isRequired}
        data-cy={`${props.dataCyPrefix}-current-password`}
      />
      {props.twoFactorCodeRequired && (
        <OneTimeCodeInput
          label={t('password.codeLabel')}
          value={props.twoFactorCode}
          onChange={props.onTwoFactorCodeChange}
          data-cy={`${props.dataCyPrefix}-two-factor-code`}
        />
      )}
    </>
  );
}
