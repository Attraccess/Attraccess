import { useState } from 'react';
import { ArrowLeft, ArrowRight } from 'lucide-react';
import { Button, useTranslations } from '@attraccess/plugins-frontend-ui';
import en from './en.json';
import de from './de.json';
import { ApiError, useRequestPasswordReset } from '@attraccess/react-query-client';
import API_ERROR_TRANSLATIONS_DE from '../../../global-translations/api-errors.de.json';
import API_ERROR_TRANSLATIONS_EN from '../../../global-translations/api-errors.en.json';
import { useToastMessage } from '../../../components/toastProvider';
import { TextField, Label, Input } from '@heroui/react';

interface PasswordResetFormProps {
  onGoBack: () => void;
}

export function PasswordResetForm({ onGoBack }: PasswordResetFormProps) {
  const { t, tExists } = useTranslations({
    en: { ...en, api: API_ERROR_TRANSLATIONS_EN },
    de: { ...de, api: API_ERROR_TRANSLATIONS_DE },
  });

  const [email, setEmail] = useState('');

  const toast = useToastMessage();

  const { mutate: requestPasswordReset, isPending } = useRequestPasswordReset(undefined, {
    onError: (error) => {
      toast.apiError({ error: error as ApiError, t, tExists, baseTranslationKey: 'api' });
    },
    onSuccess: () => {
      toast.success({
        title: t('success.title'),
        description: t('success.description'),
      });
    },
  });

  const arrowRight = <ArrowRight className="group-hover:translate-x-1 transition-transform" />;

  return (
    <>
      <div>
        <h2 className="text-3xl font-bold">{t('title')}</h2>
        <p className="mt-2 text-gray-600 dark:text-gray-300">
          <Button variant="secondary" onPress={onGoBack} data-cy="password-reset-form-go-back-button">
            <ArrowLeft />
            {t('goBackButton')}
          </Button>
        </p>
      </div>

      <TextField value={email} onChange={setEmail}>
        <Label>{t('emailLabel')}</Label>
        <Input data-cy="password-reset-form-email-input" />
      </TextField>

      <Button
        variant="primary"
        onPress={() => requestPasswordReset({ body: { email } })}
        className="w-full"
        isPending={isPending}
        isDisabled={isPending}
        data-cy="password-reset-form-submit-button"
      >
        {t('mainButton')}
        {arrowRight}
      </Button>
    </>
  );
}
