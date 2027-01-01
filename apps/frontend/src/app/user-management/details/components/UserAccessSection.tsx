import { useGetOneUserById } from '@attraccess/react-query-client';
import { Button, ConfirmableButton, useTranslations } from '@attraccess/plugins-frontend-ui';
import { formatUserDisplayName } from '@attraccess/shared';
import { useAuth } from '../../../../hooks/useAuth';
import { useKeepFocus } from './useKeepFocus';
import { useSetUserDisabledState } from './useSetUserDisabledState';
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
  const { t } = useTranslations({ en, de });
  const { user: me, hasPermission } = useAuth();
  const { data: user } = useGetOneUserById({ path: { id: userId } });
  const { mutate, mutateAsync, isPending } = useSetUserDisabledState(userId);
  useKeepFocus(user?.isDisabled);

  if (!user || me?.id === user.id || !hasPermission('users.update')) {
    return null;
  }

  return (
    <div className="flex flex-col gap-4" data-cy="user-details-access-section">
      <h3 className="font-medium">{t('disable.title')}</h3>
      <p className="text-sm text-muted">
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
  );
}
