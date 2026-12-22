import { ApiError, useChangeMyEmail, useGetCurrent, useGetCurrentKey } from '@attraccess/react-query-client';
import { Input, Label, TextField } from '@heroui/react';
import { useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { useToastMessage } from '../../../components/toastProvider';
import { ConfirmableButton, useTranslations } from '@attraccess/plugins-frontend-ui';
import API_ERROR_TRANSLATIONS_DE from '../../../global-translations/api-errors.de.json';
import API_ERROR_TRANSLATIONS_EN from '../../../global-translations/api-errors.en.json';
import { IdentityCheck } from '../identity-check/IdentityCheck';
import { useIdentityCheck } from '../identity-check/useIdentityCheck';
import en from './en.json';
import de from './de.json';

export function EmailForm() {
  const { t, tExists } = useTranslations({
    en: { ...en, apiErrors: API_ERROR_TRANSLATIONS_EN },
    de: { ...de, apiErrors: API_ERROR_TRANSLATIONS_DE },
  });

  const { data: me, isLoading: isLoadingMe } = useGetCurrent();
  const [email, setEmail] = useState('');
  const queryClient = useQueryClient();
  const trimmedEmail = email.trim();
  const isEmailValid = trimmedEmail.length > 0 && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(trimmedEmail);
  const isUnchanged = trimmedEmail.toLowerCase() === me?.email?.toLowerCase();
  const toast = useToastMessage();
  const identityCheck = useIdentityCheck();

  const { mutateAsync, isPending } = useChangeMyEmail(undefined, {
    onSuccess: () => {
      queryClient.invalidateQueries({
        queryKey: [useGetCurrentKey],
      });
      toast.success({ title: t('messages.updated') });
    },
    onError: (error) => {
      toast.apiError({ error: error as ApiError, t, tExists, baseTranslationKey: 'apiErrors' });
    },
    onSettled: identityCheck.reset,
  });

  return (
    <div className="flex flex-col gap-4">
      <TextField value={me?.email ?? ''} isDisabled={isLoadingMe} isReadOnly>
        <Label>{t('email.currentLabel')}</Label>
        <Input type="email" />
      </TextField>
      <TextField value={email} onChange={setEmail}>
        <Label>{t('email.newLabel')}</Label>
        <Input type="email" />
      </TextField>
      <IdentityCheck state={identityCheck} section="profile" />
      <ConfirmableButton
        label={t('actions.save')}
        status="warning"
        buttonProps={{ variant: 'primary' }}
        isPending={isPending}
        isDisabled={!isEmailValid || isUnchanged || !identityCheck.isReady || isPending}
        confirm={{
          title: t('modal.title'),
          message: t('modal.warning'),
          confirmLabel: t('actions.confirm'),
          cancelLabel: t('actions.cancel'),
        }}
        // After a refusal the dialog closes too: what has to be corrected is in the form behind it.
        onConfirm={() => mutateAsync({ body: { email: trimmedEmail, ...identityCheck.body } }).catch(() => undefined)}
      />
    </div>
  );
}
