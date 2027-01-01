import React, { HTMLAttributes, useCallback, useMemo, useState } from 'react';
import { cn } from '@heroui/react';
import { useQueryClient } from '@tanstack/react-query';
import { Button, useTranslations } from '@attraccess/plugins-frontend-ui';
import { useToastMessage } from '../../../../../components/toastProvider';
import { type ApiError, UseGetOneUserByIdKeyFn, useSetUserPassword } from '@attraccess/react-query-client';
import { PasswordField } from '../../../../../components/PasswordField';
import { PolicyError } from '@attraccess/shared';
import { extractPolicyErrors } from '../../../../../utils/policyErrors';

import API_ERROR_TRANSLATIONS_DE from '../../../../../global-translations/api-errors.de.json';
import API_ERROR_TRANSLATIONS_EN from '../../../../../global-translations/api-errors.en.json';
import en from './en.json';
import de from './de.json';

interface SetPasswordFormProps {
  userId: number;
  username?: string;
  email?: string;
}

export const SetPasswordForm: React.FC<SetPasswordFormProps & Omit<HTMLAttributes<HTMLDivElement>, 'children'>> = ({
  userId,
  username,
  email,
  ...divProps
}) => {
  const { t, tExists } = useTranslations({
    en: { ...en, apiErrors: API_ERROR_TRANSLATIONS_EN },
    de: { ...de, apiErrors: API_ERROR_TRANSLATIONS_DE },
  });
  const { showToast, apiError: showApiError } = useToastMessage();
  const queryClient = useQueryClient();

  const [password, setPassword] = useState<string>('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [serverErrors, setServerErrors] = useState<PolicyError[]>([]);

  const { mutate: setPasswordMutate, isPending: isSettingPassword } = useSetUserPassword(undefined, {
    onSuccess: () => {
      showToast({
        title: t('passwordUpdated'),
        type: 'success',
      });
      setPassword('');
      setConfirmPassword('');
      setServerErrors([]);
      // The page says whether a password is set.
      void queryClient.invalidateQueries({ queryKey: UseGetOneUserByIdKeyFn({ path: { id: userId } }) });
    },
    onError: (error) => {
      const policyErrors = extractPolicyErrors(error);
      if (policyErrors) {
        setServerErrors(policyErrors);
        return;
      }
      setServerErrors([]);
      showApiError({ error: error as ApiError, t, tExists, baseTranslationKey: 'apiErrors' });
    },
  });

  const passwordsDontMatch = useMemo(() => password !== confirmPassword, [password, confirmPassword]);
  const passwordEntered = useMemo(() => password.length > 0 && confirmPassword.length > 0, [password, confirmPassword]);

  const handleSubmit = useCallback(() => {
    setServerErrors([]);
    setPasswordMutate({ path: { id: userId }, body: { password } });
  }, [password, setPasswordMutate, userId]);

  return (
    <div {...divProps} className={cn(divProps.className, 'flex flex-col gap-4')}>
      <PasswordField
        value={password}
        onValueChange={(v) => {
          setPassword(v);
          setServerErrors([]);
        }}
        username={username}
        email={email}
        serverErrors={serverErrors}
        passwordLabel={t('newPassword')}
        confirmationLabel={t('confirmPassword')}
        showConfirmation
        confirmationValue={confirmPassword}
        onConfirmationChange={setConfirmPassword}
        isRequired
        autoComplete="new-password"
        dataCyPrefix="set-password-form"
      />

      <div className="flex w-full justify-end">
        <Button
          variant="primary"
          onPress={handleSubmit}
          isPending={isSettingPassword}
          data-cy="set-password-form-save-button"
          isDisabled={!passwordEntered || passwordsDontMatch}
        >
          {t('actions.setPassword')}
        </Button>
      </div>
    </div>
  );
};
