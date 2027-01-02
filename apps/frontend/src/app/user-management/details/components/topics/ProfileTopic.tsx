import { useState } from 'react';
import { useGetOneUserById } from '@attraccess/react-query-client';
import { useTranslations } from '@attraccess/plugins-frontend-ui';
import { Separator } from '@heroui/react';
import { UserIcon } from 'lucide-react';
import { useAuth } from '../../../../../hooks/useAuth';
import { useIsSsoAccount } from '../../../../../components/userNameForm/useIsSsoAccount';
import { ChangeEmailForm } from '../changeEmail';
import { ChangeNameForm } from '../changeName';
import { ChangeUsernameForm } from '../changeUsername';
import { OwnAccountLink } from '../ownAccountLink';
import { UserSheet } from '../UserSheet';
import { TopicEntry, type TopicVariant } from './TopicEntry';
import en from '../../en.json';
import de from '../../de.json';

/** Name, username and email address. Hidden from viewers who may not change them. */
export function ProfileTopic({ userId, variant }: Readonly<{ userId: number; variant: TopicVariant }>) {
  const { t } = useTranslations({ en, de });
  const { user: me, hasPermission } = useAuth();
  const { data: user } = useGetOneUserById({ path: { id: userId } });
  const isSso = useIsSsoAccount(user);
  const [isOpen, setIsOpen] = useState(false);
  if (!user || !hasPermission('users.update')) return null;

  const isSelf = me?.id === userId;
  let value = t('profile.fields');
  // On a tile, the name of an SSO user is left out: the sign-in service manages it.
  if (variant === 'tile') value = t(isSso ? 'profile.tileSso' : 'profile.tile');

  return (
    <>
      <TopicEntry
        variant={variant}
        icon={<UserIcon />}
        label={t('profile.title')}
        value={value}
        action={{ label: t('edit'), onPress: () => setIsOpen(true) }}
        data-cy="user-topic-profile"
      />
      <UserSheet isOpen={isOpen} onClose={() => setIsOpen(false)} title={t('profile.title')}>
        <div className="flex flex-col gap-6" data-cy="user-profile-sheet">
          <ChangeNameForm userId={userId} />
          <Separator />
          <ChangeUsernameForm userId={userId} />
          <Separator />
          {isSelf ? <OwnAccountLink section="profile" /> : <ChangeEmailForm userId={userId} />}
        </div>
      </UserSheet>
    </>
  );
}
