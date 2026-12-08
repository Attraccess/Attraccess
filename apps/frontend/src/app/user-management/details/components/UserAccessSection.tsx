import {
  ApiError,
  useFindManyKey,
  useGetOneUserById,
  UseGetOneUserByIdKeyFn,
  useSetUserDisabled,
} from '@attraccess/react-query-client';
import { Button, ConfirmableButton, useTranslations } from '@attraccess/plugins-frontend-ui';
import { formatUserDisplayName } from '@attraccess/shared';
import { useQueryClient } from '@tanstack/react-query';
import { BanIcon } from 'lucide-react';
import { FlatSection } from '../../../../components/flatSection';
import { useToastMessage } from '../../../../components/toastProvider';
import API_ERROR_TRANSLATIONS_EN from '../../../../global-translations/api-errors.en.json';
import API_ERROR_TRANSLATIONS_DE from '../../../../global-translations/api-errors.de.json';
import { useAuth } from '../../../../hooks/useAuth';
import en from '../en.json';
import de from '../de.json';

interface Props {
  userId: number;
}

/**
 * User management → user: disables or enables the account. Disabling asks first, as it ends the user's sessions.
 * Hidden for your own account and without `users.update`.
 */
export function UserAccessSection({ userId }: Readonly<Props>) {
  const { t, tExists } = useTranslations({
    en: { ...en, apiErrors: API_ERROR_TRANSLATIONS_EN },
    de: { ...de, apiErrors: API_ERROR_TRANSLATIONS_DE },
  });
  const toast = useToastMessage();
  const queryClient = useQueryClient();
  const { user: me, hasPermission } = useAuth();
  const { data: user } = useGetOneUserById({ path: { id: userId } });

  const { mutate, mutateAsync, isPending } = useSetUserDisabled(undefined, {
    onSuccess: (updated) => {
      queryClient.invalidateQueries({ queryKey: UseGetOneUserByIdKeyFn({ path: { id: userId } }) });
      queryClient.invalidateQueries({ queryKey: [useFindManyKey] });
      toast.success({
        title: t(updated.isDisabled ? 'disable.success.disabled' : 'disable.success.enabled'),
        description: t(
          updated.isDisabled ? 'disable.success.disabledDescription' : 'disable.success.enabledDescription',
          { name: formatUserDisplayName(updated) },
        ),
      });
    },
    onError: (error) => {
      toast.apiError({ error: error as ApiError, t, tExists, baseTranslationKey: 'apiErrors' });
    },
  });

  if (!user || me?.id === user.id || !hasPermission('users.update')) {
    return null;
  }

  return (
    <FlatSection icon={<BanIcon size={16} />} title={t('disable.title')} data-cy="user-details-access-section">
      <div className="flex flex-col gap-4">
        <p className="text-sm text-default-500">
          {t(user.isDisabled ? 'disable.disabledDescription' : 'disable.enabledDescription')}
        </p>
        <div className="flex w-full justify-end">
          {user.isDisabled ? (
            <Button
              variant="secondary"
              isPending={isPending}
              onPress={() => mutate({ path: { id: user.id }, body: { isDisabled: false } })}
              data-cy="admin-enable-user-button"
            >
              {t('disable.actions.enable')}
            </Button>
          ) : (
            <ConfirmableButton
              label={t('disable.actions.disable')}
              status="warning"
              isPending={isPending}
              confirm={{
                title: t('disable.modal.title'),
                message: t('disable.modal.description', { name: formatUserDisplayName(user) }),
                confirmLabel: t('disable.actions.disable'),
                cancelLabel: t('disable.actions.cancel'),
                confirmDataCy: 'admin-disable-user-confirm-button',
              }}
              onConfirm={() => mutateAsync({ path: { id: user.id }, body: { isDisabled: true } })}
              data-cy="admin-disable-user-button"
            />
          )}
        </div>
      </div>
    </FlatSection>
  );
}
