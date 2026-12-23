import React from 'react';
import { Spinner } from '@heroui/react';
import { useTranslations } from '@attraccess/plugins-frontend-ui';

const en = { loading: 'Loading...' };
const de = { loading: 'Wird geladen…' };

export function Loading() {
  const { t } = useTranslations({ en, de });

  return (
    <div className="min-h-screen flex items-center justify-center">
      <div className="flex flex-col items-center space-y-4">
        <Spinner color="accent" data-cy="loading-spinner" />
        <div className="text-gray-500 dark:text-gray-400 text-sm font-medium">{t('loading')}</div>
      </div>
    </div>
  );
}
