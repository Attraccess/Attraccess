import { useGetOneUserById } from '@attraccess/react-query-client';
import { Button, StatusAlert, useTranslations } from '@attraccess/plugins-frontend-ui';
import { useAuth } from '../../../../hooks/useAuth';
import { useKeepFocus } from './useKeepFocus';
import { useSetUserDisabledState } from './useSetUserDisabledState';
import en from '../en.json';
import de from '../de.json';

/** Says what a disabled account is refused, and enables it for those who may. */
export function DisabledNotice({ userId }: Readonly<{ userId: number }>) {
  const { t } = useTranslations({ en, de });
  const { user: me, hasPermission } = useAuth();
  const { data: user } = useGetOneUserById({ path: { id: userId } });
  const { mutate, isPending } = useSetUserDisabledState(userId);
  useKeepFocus(user?.isDisabled);
  if (!user?.isDisabled) return null;

  return (
    <StatusAlert status="danger" data-cy="user-details-disabled-notice">
      <span className="flex flex-col items-start gap-2">
        {t('disable.disabledDescription')}
        {hasPermission('users.update') && me?.id !== userId ? (
          <Button
            variant="secondary"
            size="sm"
            isPending={isPending}
            onPress={() => mutate({ path: { id: userId }, body: { isDisabled: false } })}
            data-cy="user-details-enable-button"
          >
            {t('disable.actions.enable')}
          </Button>
        ) : null}
      </span>
    </StatusAlert>
  );
}
