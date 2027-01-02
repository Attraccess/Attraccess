import { useNavigate } from 'react-router-dom';
import { ApiError, useDeleteUser, useGetOneUserById } from '@attraccess/react-query-client';
import { ConfirmableButton, useTranslations } from '@attraccess/plugins-frontend-ui';
import { formatUserDisplayName } from '@attraccess/shared';
import { useToastMessage } from '../../../../components/toastProvider';
import API_ERROR_TRANSLATIONS_EN from '../../../../global-translations/api-errors.en.json';
import API_ERROR_TRANSLATIONS_DE from '../../../../global-translations/api-errors.de.json';
import { useAuth } from '../../../../hooks/useAuth';
import en from '../en.json';
import de from '../de.json';

/** Deletes another user's account after a confirmation. Hidden for your own account and without `users.delete`. */
export function DeleteUserSection({ userId }: Readonly<{ userId: number }>) {
  const { t, tExists } = useTranslations({
    en: { ...en, apiErrors: API_ERROR_TRANSLATIONS_EN },
    de: { ...de, apiErrors: API_ERROR_TRANSLATIONS_DE },
  });
  const navigate = useNavigate();
  const toast = useToastMessage();
  const { user: me, hasPermission } = useAuth();
  const { data: user } = useGetOneUserById({ path: { id: userId } });

  const { mutateAsync: deleteUser, isPending } = useDeleteUser(undefined, {
    onSuccess: () => {
      toast.success({
        title: t('delete.success.title'),
        description: t('delete.success.description', { name: user ? formatUserDisplayName(user) : '' }),
      });
      navigate('/users');
    },
    onError: (error) => {
      toast.apiError({ error: error as ApiError, t, tExists, baseTranslationKey: 'apiErrors' });
    },
  });

  if (!user || me?.id === userId || !hasPermission('users.delete')) return null;

  return (
    <div className="flex flex-col gap-4" data-cy="user-details-delete-section">
      <h3 className="font-medium">{t('delete.title')}</h3>
      <p className="text-sm text-muted">{t('delete.description')}</p>
      <div className="flex w-full justify-end">
        <ConfirmableButton
          label={t('delete.actions.open')}
          status="error"
          isPending={isPending}
          buttonProps={{ variant: 'danger-soft' }}
          confirm={{
            title: t('delete.modal.title'),
            message: t('delete.modal.description'),
            confirmLabel: t('delete.actions.confirm'),
            cancelLabel: t('delete.actions.cancel'),
            confirmDataCy: 'admin-delete-user-confirm-button',
          }}
          onConfirm={() => deleteUser({ path: { id: userId } })}
          data-cy="admin-delete-user-open-modal"
        />
      </div>
    </div>
  );
}
