import { useState } from 'react';
import { Skeleton } from '@heroui/react';
import { Button, useTranslations } from '@attraccess/plugins-frontend-ui';
import {
  ApiError,
  SelfIdentityCheckMethod,
  useChangeMyPassword,
  useGetIdentityCheckOptions,
} from '@attraccess/react-query-client';
import { PolicyError } from '@attraccess/shared';
import { PasswordField } from '../../../components/PasswordField';
import { useToastMessage } from '../../../components/toastProvider';
import API_ERROR_TRANSLATIONS_DE from '../../../global-translations/api-errors.de.json';
import API_ERROR_TRANSLATIONS_EN from '../../../global-translations/api-errors.en.json';
import { extractPolicyErrors } from '../../../utils/policyErrors';
import { CurrentPasswordFields } from '../identity-check/CurrentPasswordFields';
import { isCurrentPasswordComplete } from '../identity-check/isCurrentPasswordComplete';
import de from './de.json';
import en from './en.json';

interface ChangePasswordFormProps {
  username: string;
}

/** Changes the own password. It always needs the old one; a passkey or a company sign-in does not replace it. */
export function ChangePasswordForm({ username }: Readonly<ChangePasswordFormProps>) {
  const { t, tExists } = useTranslations({
    en: { ...en, apiErrors: API_ERROR_TRANSLATIONS_EN },
    de: { ...de, apiErrors: API_ERROR_TRANSLATIONS_DE },
  });
  const toast = useToastMessage();
  const { data: options, isError, refetch } = useGetIdentityCheckOptions();

  const [currentPassword, setCurrentPassword] = useState('');
  const [twoFactorCode, setTwoFactorCode] = useState('');
  const [password, setPassword] = useState('');
  const [confirmation, setConfirmation] = useState('');
  const [policyErrors, setPolicyErrors] = useState<PolicyError[]>([]);

  const { mutate: changePassword, isPending } = useChangeMyPassword(undefined, {
    onSuccess: () => {
      toast.success({ title: t('success.title'), description: t('success.description') });
      setCurrentPassword('');
      setPassword('');
      setConfirmation('');
    },
    onError: (error) => {
      const violations = extractPolicyErrors(error);
      setPolicyErrors(violations ?? []);
      if (!violations) toast.apiError({ error: error as ApiError, t, tExists, baseTranslationKey: 'apiErrors' });
      // The refusal may come from a setting changed on another device, such as two-factor turned on.
      void refetch();
    },
    // The code changes every 30 seconds, so the next attempt needs a new one.
    onSettled: () => setTwoFactorCode(''),
  });

  if (!options) {
    return isError ? (
      <p role="alert" className="text-sm text-danger">
        {t('loadFailed')}
      </p>
    ) : (
      <Skeleton className="h-10 w-full" />
    );
  }
  if (options.isSsoUser) return <p className="text-sm text-muted">{t('ssoHint')}</p>;
  if (!options.methods.includes(SelfIdentityCheckMethod.PASSWORD)) {
    return <p className="text-sm text-muted">{t('noPasswordHint')}</p>;
  }

  const isComplete =
    isCurrentPasswordComplete({ currentPassword, twoFactorCode }, options.twoFactorCodeRequired) &&
    password.length > 0 &&
    password === confirmation;

  return (
    <div className="flex flex-col gap-4">
      <CurrentPasswordFields
        currentPassword={currentPassword}
        onCurrentPasswordChange={setCurrentPassword}
        twoFactorCodeRequired={options.twoFactorCodeRequired}
        twoFactorCode={twoFactorCode}
        onTwoFactorCodeChange={setTwoFactorCode}
        isRequired
        dataCyPrefix="change-password"
      />
      <PasswordField
        value={password}
        onValueChange={(value) => {
          setPassword(value);
          setPolicyErrors([]);
        }}
        username={username}
        serverErrors={policyErrors}
        passwordLabel={t('newPassword')}
        confirmationLabel={t('confirmPassword')}
        showConfirmation
        confirmationValue={confirmation}
        onConfirmationChange={setConfirmation}
        isRequired
        dataCyPrefix="change-password"
      />
      <p className="text-sm text-muted">{t('effects')}</p>
      <div className="flex w-full justify-end">
        <Button
          variant="primary"
          onPress={() =>
            changePassword({
              body: { currentPassword, password, ...(options.twoFactorCodeRequired ? { twoFactorCode } : {}) },
            })
          }
          isPending={isPending}
          isDisabled={!isComplete}
          data-cy="change-password-save-button"
        >
          {t('save')}
        </Button>
      </div>
    </div>
  );
}
