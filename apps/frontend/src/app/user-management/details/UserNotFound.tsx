import { PageHeader, useTranslations } from '@attraccess/plugins-frontend-ui';
import { Button } from '@heroui/react';
import { ArrowLeft } from 'lucide-react';
import { useNavigate } from 'react-router-dom';
import en from './en.json';
import de from './de.json';

/** A numeric user id the API answered 404 for, with the way back to the user list (ATT-1330). */
export function UserNotFound() {
  const { t } = useTranslations({ en, de });
  const navigate = useNavigate();

  return (
    <div data-cy="user-not-found">
      <PageHeader title={t('notFound.title')} backTo="/users" />
      <div className="flex flex-col items-center gap-4 py-12 text-center">
        <p className="text-default-500">{t('notFound.description')}</p>
        <Button variant="ghost" onPress={() => navigate('/users')} data-cy="user-not-found-back-button">
          <ArrowLeft className="w-4 h-4" />
          {t('notFound.backToUsers')}
        </Button>
      </div>
    </div>
  );
}
