import { useState } from 'react';
import { useGetOneUserById } from '@attraccess/react-query-client';
import { Button, useTranslations } from '@attraccess/plugins-frontend-ui';
import { BanIcon } from 'lucide-react';
import { useAuth } from '../../../../../hooks/useAuth';
import { DeleteUserSection } from '../DeleteUserSection';
import { UserAccessSection } from '../UserAccessSection';
import { UserSheet } from '../UserSheet';
import { TopicEntry, type TopicVariant } from './TopicEntry';
import en from '../../en.json';
import de from '../../de.json';

/** Disabling, enabling and deleting the account. Neither is offered for your own account, and one line says so. */
export function AccountTopic({ userId, variant }: Readonly<{ userId: number; variant: TopicVariant }>) {
  const { t } = useTranslations({ en, de });
  const { user: me, hasPermission } = useAuth();
  const { data: user } = useGetOneUserById({ path: { id: userId } });
  const [isOpen, setIsOpen] = useState(false);
  const mayDisable = hasPermission('users.update');
  const mayDelete = hasPermission('users.delete');
  if (!user || (!mayDisable && !mayDelete)) return null;

  const isSelf = me?.id === userId;
  const disableWord = t(user.isDisabled ? 'account.enable' : 'account.disable');
  let offered = t(user.isDisabled ? 'account.enableOrDelete' : 'account.disableOrDelete');
  if (!mayDelete) offered = disableWord;
  else if (!mayDisable) offered = t('account.delete');

  const trigger = (() => {
    if (variant === 'tile') {
      return (
        <TopicEntry
          variant="tile"
          icon={<BanIcon />}
          label={t('account.title')}
          value={isSelf ? t('account.ownAccount') : offered}
          action={isSelf ? undefined : { label: offered, onPress: () => setIsOpen(true) }}
          data-cy="user-topic-account"
        />
      );
    }
    if (isSelf) {
      return (
        <p className="text-sm text-muted" data-cy="user-topic-account">
          {t('account.ownAccount')}
        </p>
      );
    }
    return (
      <Button variant="outline" fullWidth onPress={() => setIsOpen(true)} data-cy="user-topic-account">
        <BanIcon className="size-4" aria-hidden="true" />
        {offered}
      </Button>
    );
  })();

  return (
    <>
      {trigger}
      <UserSheet isOpen={isOpen} onClose={() => setIsOpen(false)} title={offered}>
        <div className="flex flex-col gap-8">
          <UserAccessSection userId={userId} />
          <DeleteUserSection userId={userId} />
        </div>
      </UserSheet>
    </>
  );
}
